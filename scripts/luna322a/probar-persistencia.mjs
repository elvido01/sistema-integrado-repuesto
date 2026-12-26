// Luna 3.2.2-A — PRUEBA DE PERSISTENCIA de sql/luna_322a_auditoria_busquedas.sql SIN aplicarla: todo en BEGIN … ROLLBACK (nada persiste).
// Las decisiones se arman con el CÓDIGO REAL (motor + auditoriaBusqueda + VERSION_PRODUCCION) sobre el inventario REAL de Morla en solo
// lectura (A, F/G) o con una fuente aislada en memoria (B vacía, E con error). Luego se llama a la ruta REAL de guardado
// (public.luna_prod_guardar) y se LEE la fila guardada. Conversación y mensajes SINTÉTICOS (ningún cliente).
//   node scripts/luna322a/probar-persistencia.mjs → docs/evidencias/luna322a/sql_persistencia.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
import { conversar, fuente } from '../luna31/inventario-lectura.mjs';
import { auditoriaBusqueda } from '../../supabase/functions/_shared/luna2924/auditoria.mjs';
import { VERSION_PRODUCCION } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
const M = '00000000-0000-0000-0000-000000000001', CONV = '322a0000-0000-4000-8000-000000000001', OTRO = '322a0000-0000-4000-8000-0000000000ff';
const msg = (n) => `322a0000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const ACC = { cotizar: 'cotizar', cotizar_parcial: 'cotizar', aclarar: 'aclarar', derivar: 'derivar', responder: 'responder' };
const vacia = { ...fuente, buscar: async () => [] };
const rota = { ...fuente, buscar: async () => { throw new Error('inventario no disponible (simulado)'); } };
async function caso(nombre, mensajes, op = {}) {
  const r = (await conversar(mensajes, op)).r;
  const o = { ...r, accion: ACC[r.decision] || r.decision, estado: { motor: r.estado }, intencion_luna: r.intencion?.intencion };
  return { nombre, decision: { modo: 'nuevo', version: `${VERSION_PRODUCCION} (prueba)`, accion: o.accion, texto: null, motivo: r.motivo || null, intencion: o.intencion_luna,
    busquedas: [], costo_usd: 0, llamadas: 0, ms: 1, tenant_id: OTRO, auditoria_busqueda: auditoriaBusqueda(o) } };
}
const casos = [
  await caso('A_con_resultados', ['Necesito una muela del selector para TVS 125']),
  await caso('B_sin_resultados', ['Necesito una muela del selector para TVS 125'], { fuente: vacia }),
  await caso('E_fallida', ['Necesito una muela del selector para TVS 125'], { fuente: rota }),
  await caso('F_G_descartes_sin_lineas', ['Tienen la orquilla de los cambios para TVS?']),
  await caso('C_saludo', ['Hola, buenos días']),
  await caso('D_pieza_sin_identificar', ['Necesito la chupeta esa para la moto']),
];
const grande = { ...casos[0].decision, auditoria_busqueda: { ...casos[0].decision.auditoria_busqueda, relleno: 'x'.repeat(20000) } };
const J = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const leer = (n) => `(select jsonb_build_object('tenant_ok', tenant_id = '${M}', 'version', version, 'escenario', auditoria_busqueda->>'escenario', 'escenarios', auditoria_busqueda->'escenarios', 'realizada', auditoria_busqueda->'realizada',
  'consultas', auditoria_busqueda->'consultas', 'candidatos', auditoria_busqueda->'candidatos', 'descartados', auditoria_busqueda->'descartados', 'motivo_sin_busqueda', auditoria_busqueda->>'motivo_sin_busqueda',
  'terminos', auditoria_busqueda->'terminos', 'filtros', auditoria_busqueda->'filtros', 'truncado', auditoria_busqueda->'truncado', 'bytes', octet_length(auditoria_busqueda::text)) from luna_prod.decisiones where message_id = '${msg(n)}')`;
const guardar = (n, d) => `update luna_prod.conversaciones set bloqueo_msg = '${msg(n)}', pendiente_decision = null where conversation_id = '${CONV}';
insert into _r select '${n}', jsonb_build_object('guardar', public.luna_prod_guardar('${CONV}', '${msg(n)}', null, ${J(d)}));
update _r set r = r || jsonb_build_object('leido', ${leer(n)}) where n = '${n}';`;
const q = `BEGIN;
create temp table _r(n text, r jsonb);
insert into _r select 'aprobados_antes', to_jsonb((select count(*) from luna_conocimiento.conocimientos where tenant_id = '${M}' and estado = 'aprobada'));
${readFileSync('sql/luna_322a_auditoria_busquedas.sql', 'utf8')}
insert into public.sales_conversations (id, tenant_id, platform, bot_enabled) values ('${CONV}', '${M}', 'whatsapp', false);
insert into luna_prod.conversaciones (conversation_id, tenant_id, asignado, bucket) values ('${CONV}', '${M}', 'nuevo', 0);
${casos.map((c, i) => guardar(i + 1, c.decision)).join('\n')}
${guardar(1, casos[0].decision).split(`'1'`).join(`'duplicado'`)}
insert into _r select 'filas_mensaje_1', to_jsonb((select count(*) from luna_prod.decisiones where message_id = '${msg(1)}'));
${guardar(7, grande)}
insert into _r select 'anon_puede_leer', to_jsonb(has_table_privilege('anon', 'luna_prod.decisiones', 'select') or has_table_privilege('authenticated', 'luna_prod.decisiones', 'select'));
insert into _r select 'rls_activo', to_jsonb((select relrowsecurity from pg_class where oid = 'luna_prod.decisiones'::regclass));
insert into _r select 'historicas_sin_tocar', to_jsonb((select count(*) from luna_prod.decisiones where auditoria_busqueda is not null and conversation_id <> '${CONV}'));
${readFileSync('sql/luna_322a_auditoria_busquedas_revertir.sql', 'utf8')}
insert into _r select 'revertida', to_jsonb(position('auditoria_busqueda' in pg_get_functiondef('public.luna_prod_guardar(uuid,uuid,jsonb,jsonb)'::regprocedure)) = 0);
${guardar(8, casos[0].decision)}
insert into _r select 'aprobados_despues', to_jsonb((select count(*) from luna_conocimiento.conocimientos where tenant_id = '${M}' and estado = 'aprobada'));
select json_object_agg(n, r) r from _r;
ROLLBACK;`;
const api = (query) => fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
const res = await api(q); const t = await res.text();
let r = null; try { const j = JSON.parse(t); r = (Array.isArray(j) ? j.find((x) => x?.r) : null)?.r ?? j; } catch { r = t.slice(0, 3000); }
// Después del ROLLBACK (solo lectura): no quedó nada de la prueba y producción sigue sin la columna.
const despues = await (await api(`BEGIN; SET TRANSACTION READ ONLY; select json_build_object('filas_prueba', (select count(*) from luna_prod.decisiones where conversation_id = '${CONV}'),
  'conversacion_prueba', (select count(*) from public.sales_conversations where id = '${CONV}'), 'columna_en_produccion', (select count(*) from information_schema.columns where table_schema = 'luna_prod' and table_name = 'decisiones' and column_name = 'auditoria_busqueda')) r; COMMIT;`)).json();
const out = { migracion: 'sql/luna_322a_auditoria_busquedas.sql', reversion: 'sql/luna_322a_auditoria_busquedas_revertir.sql', aplicada: false, probada: new Date().toISOString(), modo: 'BEGIN … ROLLBACK (nada persiste)', http: res.status,
  version_probada: VERSION_PRODUCCION, decisiones_js: casos.map((c) => ({ caso: c.nombre, accion: c.decision.accion, auditoria: c.decision.auditoria_busqueda })), resultado_sql: r, despues_del_rollback: despues };
mkdirSync('docs/evidencias/luna322a', { recursive: true });
writeFileSync('docs/evidencias/luna322a/sql_persistencia.json', JSON.stringify(out, null, 1) + '\n');
console.log(res.status, JSON.stringify(r, null, 1).slice(0, 5000)); console.log('después', JSON.stringify(despues));
