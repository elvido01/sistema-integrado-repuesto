// Luna 2.9.2.3-D — foto de producción ANTES y DESPUÉS (solo lectura). Compara lo que no debía cambiar.
//   node scripts/luna2923d/foto-produccion.mjs antes|despues
import { sql } from '../luna2923c/nube.mjs';
import { leerToken } from '../secretoLocal.mjs';
import { guardar, leer } from './evidencia.mjs';
const cual = process.argv[2];
if (!['antes', 'despues'].includes(cual)) throw new Error('indica antes o despues');
const md5 = (t, orden, filtro = 'true') => `(select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by ${orden}), '')) from ${t} x where ${filtro})`;
const MIO = `(p.proname like 'luna\\_lab\\_%' or p.pronamespace = 'luna_lab'::regnamespace)`;
const r = (await sql(`select json_build_object(
  'funciones_sql_no_laboratorio', (select json_object_agg(p.oid::regprocedure::text, md5(p.prosrc)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not ${MIO}),
  'triggers', (select md5(string_agg(pg_get_triggerdef(t.oid), '|' order by t.oid)) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'public'::regnamespace and not t.tgisinternal),
  'politicas_rls', (select md5(string_agg(to_jsonb(p)::text, '|' order by p.tablename, p.policyname)) from pg_policies p where p.schemaname = 'public'),
  'columnas', (select md5(string_agg(table_name || column_name || data_type, '|' order by table_name, ordinal_position)) from information_schema.columns where table_schema = 'public'),
  'tareas_programadas', (select json_object_agg(jobname, md5(schedule || command || active)) from cron.job where command not ilike '%luna_lab%'),
  'agentes_ia', ${md5('public.agentes_ia', 'to_jsonb(x)::text')},
  'morla_productos_activos', (select count(*) from public.productos where tenant_id = '00000000-0000-0000-0000-000000000001' and activo),
  'mensajes_con_marca_del_laboratorio', (select count(*) from public.sales_messages m where to_jsonb(m)::text ilike '%luna-laboratorio%' or to_jsonb(m)::text ilike '%LAB-MORLA-%'),
  'presupuesto', (select json_build_object('limite', limite_usd, 'gastado', gastado_usd, 'oficial', gastado_oficial_usd, 'llamadas', llamadas) from luna_lab.presupuestos)) r`))[0].r;
const f = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/functions', { headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}` } }).then((x) => x.json());
const foto = { cuando: new Date().toISOString(), ...r, edge: Object.fromEntries(f.map((x) => [x.slug, { version: x.version, estado: x.status, actualizado: new Date(x.updated_at).toISOString() }])) };
guardar(`produccion-${cual}.json`, foto);
console.log(cual, 'edge:', f.length, 'funciones SQL:', Object.keys(r.funciones_sql_no_laboratorio).length, JSON.stringify(r.presupuesto), 'lab en mensajes:', r.mensajes_con_marca_del_laboratorio);
if (cual === 'despues') {
  const a = leer('produccion-antes.json'), dif = [];
  const cmp = (n, x, y) => { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) dif.push(`${n}: ${k}`); };
  cmp('función SQL', a.funciones_sql_no_laboratorio, foto.funciones_sql_no_laboratorio); cmp('tarea', a.tareas_programadas, foto.tareas_programadas); cmp('edge', a.edge, foto.edge);
  for (const k of ['triggers', 'politicas_rls', 'columnas', 'agentes_ia', 'morla_productos_activos', 'mensajes_con_marca_del_laboratorio']) if (a[k] !== foto[k]) dif.push(k);
  console.log('diferencias:', dif.length ? dif : 'ninguna'); guardar('produccion-diferencias.json', { antes: a.cuando, despues: foto.cuando, diferencias: dif });
}
