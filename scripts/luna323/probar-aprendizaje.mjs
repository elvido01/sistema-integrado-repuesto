// Luna 3.2.3 — prueba C: propuestas de aprendizaje con alternativas, en BEGIN … ROLLBACK (nada persiste; nada se aprueba).
// Las propuestas salen del CÓDIGO REAL (aprendizajeDe) sobre la conversación del tanque reproducida con el motor determinista y el
// inventario REAL de Morla en solo lectura (sin GPT, sin fotos). Comprueba:
//   1) la primera derivación deja «producto no encontrado» (tanque para Haojue KA150);
//   2) cuando el cliente acepta algo adaptable, la MISMA propuesta pendiente se ACTUALIZA (pregunta nueva con los códigos reales de la
//      búsqueda de alternativas; lo anterior queda en historial), sin duplicarse;
//   3) una propuesta ya respondida no se pisa; 4) otra empresa no ve ni mezcla la propuesta (aislamiento); 5) 0 aprobaciones automáticas.
//   node scripts/luna323/probar-aprendizaje.mjs → docs/evidencias/luna323/sql_aprendizaje.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
import { conversar } from '../luna31/inventario-lectura.mjs';
import { aprendizajeDe } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
const M = '00000000-0000-0000-0000-000000000001';
const OTRA = '0fa9673b-6cc9-42f5-9336-5a8dda6fdcd4'; // otra empresa real del sistema; su config de Luna solo existe dentro de la transacción
const CONV = '32300000-0000-4000-8000-0000000000c1';
const msg = (n) => `32300000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`;
// La moto de la prueba es SINTÉTICA («Zuma ZQ150»): la conversación real del tanque ya tiene una propuesta RESPONDIDA por el dueño y
// la prueba no debe mezclarse con ella. Con la moto real solo se comprueba que esa respuesta humana queda intacta (paso 6).
const c = await conversar(['Necesito el tanque de una Zuma ZQ150', 'Si aparece uno similar que se le pueda adaptar también me funciona']);
const cr = await conversar(['Necesito el tanque de una Haojue kA150', 'Si aparece uno similar que se le pueda adaptar también me funciona']);
const pr = aprendizajeDe({ ...cr.r, accion: cr.r.decision, estado: { motor: cr.r.estado }, intencion_luna: 'producto' }, [], { messageId: 'x' }).filter((x) => x.tipo === 'producto_no_encontrado');
const comoOrq = (t) => ({ ...t, accion: t.decision, estado: { motor: t.estado }, intencion_luna: 'producto' });
// conversar() devuelve el último resultado completo; el primero se reconstruye corriendo solo el primer mensaje.
const c1 = await conversar(['Necesito el tanque de una Zuma ZQ150']);
const p1 = aprendizajeDe(comoOrq(c1.r), [], { messageId: 'x' }).filter((x) => x.tipo === 'producto_no_encontrado');
const p2 = aprendizajeDe(comoOrq(c.r), [], { messageId: 'x' }).filter((x) => x.tipo === 'producto_no_encontrado');
if (!p1.length || !p2.length) throw new Error('el código no produjo las dos propuestas esperadas: ' + JSON.stringify({ p1: p1.length, p2: p2.length }));
const J = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const ins = (t, n, x) => `insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values ('${t}', '${CONV}', '${msg(n)}', '${x.tipo}', ${J(x.detalle)});`;
const lista = (t) => `(select coalesce(json_agg(json_build_object('tenant', left(tenant_id::text, 8), 'tipo', tipo, 'veces', veces, 'estado', estado, 'pregunta', pregunta, 'motivo', motivo,
  'candidatos', (select json_agg(x->>'codigo') from jsonb_array_elements(candidatos) x), 'historial', (select json_agg(h->>'pregunta') from jsonb_array_elements(coalesce(historial, '[]'::jsonb)) h)) order by creado_en), '[]'::json)
  from luna_conocimiento.preguntas where conversation_id = '${CONV}' and tenant_id = '${t}')`;
const q = `BEGIN;
create temp table _r(n text, r json);
insert into _r select 'aprobados_antes', to_json((select count(*) from luna_conocimiento.conocimientos where tenant_id = '${M}' and estado = 'aprobada'));
${p1.map((x, i) => ins(M, i + 1, x)).join('\n')}
insert into _r select '1_primera_derivacion', ${lista(M)};
${p2.map((x, i) => ins(M, 10 + i, x)).join('\n')}
insert into _r select '2_acepta_adaptable_actualiza', ${lista(M)};
${p2.map((x, i) => ins(M, 15 + i, x)).join('\n')}
insert into _r select '3_repetida_sin_duplicar', ${lista(M)};
update luna_conocimiento.preguntas set respuesta = '{"texto":"respuesta humana simulada (prueba)"}'::jsonb where conversation_id = '${CONV}' and tenant_id = '${M}';
${p1.map((x, i) => ins(M, 20 + i, x)).join('\n')}
insert into _r select '4_respondida_no_se_pisa', ${lista(M)};
insert into luna_prod.config (tenant_id, motor, porcentaje) values ('${OTRA}', 'anterior', 0) on conflict (tenant_id) do nothing;
${p2.map((x, i) => ins(OTRA, 30 + i, x)).join('\n')}
insert into _r select '5_otra_empresa', ${lista(OTRA)};
insert into _r select '5_morla_sin_cambios', ${lista(M)};
insert into _r select '6_real_antes', (select json_build_object('estado', estado, 'veces', veces, 'pregunta', pregunta, 'respuesta', respuesta) from luna_conocimiento.preguntas where tenant_id = '${M}' and huella = 'bb5f318aec7d14cd351ad55d736479d5');
${pr.map((x, i) => ins(M, 40 + i, x)).join('\n')}
insert into _r select '6_real_respondida_intacta', (select json_build_object('estado', estado, 'veces', veces, 'pregunta', pregunta, 'respuesta', respuesta) from luna_conocimiento.preguntas where tenant_id = '${M}' and huella = 'bb5f318aec7d14cd351ad55d736479d5');
insert into _r select 'preguntas_de_la_prueba', to_json((select count(*) from luna_conocimiento.preguntas where conversation_id = '${CONV}'));
insert into _r select 'aprobados_despues', to_json((select count(*) from luna_conocimiento.conocimientos where tenant_id = '${M}' and estado = 'aprobada'));
insert into _r select 'compatibilidades_despues', to_json((select count(*) from luna_conocimiento.compatibilidades));
insert into _r select 'aprobadas_automaticamente', to_json((select count(*) from luna_conocimiento.preguntas where conversation_id = '${CONV}' and estado <> 'pendiente'));
select json_object_agg(n, r) r from _r;
ROLLBACK;`;
const consulta = (query) => fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
const res = await consulta(q);
const t = await res.text(); let out; try { const j = JSON.parse(t); out = (Array.isArray(j) ? j.find((x) => x?.r) : null)?.r ?? j; } catch { out = t.slice(0, 3000); }
// Después del ROLLBACK: nada quedó (ni propuestas de la prueba ni la config de la otra empresa).
const d = await (await consulta(`select (select count(*) from luna_conocimiento.preguntas where conversation_id = '${CONV}') preguntas, (select count(*) from luna_prod.aprendizaje where conversation_id = '${CONV}') aprendizaje, (select count(*) from luna_prod.config where tenant_id = '${OTRA}') config_otra`)).json();
const doc = { modo: 'BEGIN … ROLLBACK (nada persiste)', motor: 'determinista + inventario real en solo lectura (sin GPT, sin fotos)', probada: new Date().toISOString(), http: res.status,
  propuestas_js: { primera: p1, acepta_adaptable: p2 }, resultado_sql: out, despues_del_rollback: d };
const ok = {
  actualiza_sin_duplicar: Array.isArray(out?.['3_repetida_sin_duplicar']) && out['3_repetida_sin_duplicar'].length === 1 && (out['3_repetida_sin_duplicar'][0].historial || []).length >= 1,
  pregunta_con_codigos: /acepta una alternativa adaptable/.test(out?.['2_acepta_adaptable_actualiza']?.[0]?.pregunta || '') && /\b[A-Z0-9-]{4,}\b.*sin compatibilidad confirmada/.test(out?.['2_acepta_adaptable_actualiza']?.[0]?.pregunta || ''),
  respondida_no_se_pisa: out?.['4_respondida_no_se_pisa']?.[0]?.pregunta === out?.['3_repetida_sin_duplicar']?.[0]?.pregunta,
  aislamiento: (out?.['5_otra_empresa'] || []).length === 1 && JSON.stringify(out?.['5_morla_sin_cambios']) === JSON.stringify(out?.['4_respondida_no_se_pisa']),
  sin_aprobacion: out?.aprobados_antes === out?.aprobados_despues && out?.aprobadas_automaticamente === 0,
  real_respondida_intacta: out?.['6_real_respondida_intacta']?.estado === 'respondida' && out?.['6_real_respondida_intacta']?.pregunta === out?.['6_real_antes']?.pregunta && JSON.stringify(out?.['6_real_respondida_intacta']?.respuesta) === JSON.stringify(out?.['6_real_antes']?.respuesta),
  rollback: Number(d?.[0]?.preguntas) === 0 && Number(d?.[0]?.aprendizaje) === 0 && Number(d?.[0]?.config_otra) === 0,
};
doc.comprobaciones = ok;
mkdirSync('docs/evidencias/luna323', { recursive: true });
writeFileSync('docs/evidencias/luna323/sql_aprendizaje.json', JSON.stringify(doc, null, 1) + '\n');
console.log(res.status, JSON.stringify(ok), '\n', JSON.stringify(out, null, 1).slice(0, 5000));
