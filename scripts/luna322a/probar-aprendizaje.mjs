// Luna 3.2.2-A — propuestas de aprendizaje con muela → horquilla, en BEGIN … ROLLBACK (nada persiste; nada se aprueba).
// Las propuestas salen del CÓDIGO REAL (aprendizajeDe) sobre la conversación TVS reproducida con el motor y el inventario real (solo lectura);
// la interpretación de la foto es SIMULADA (texto estructurado: NO es una foto real ni se presenta como tal).
// Comprueba: piezas distintas conservadas, candidatos correctos, evidencia nueva ACTUALIZA la propuesta pendiente (historial en «evidencia»),
// una respondida no se pisa, sin duplicados, 0 conocimientos aprobados nuevos.
//   node scripts/luna322a/probar-aprendizaje.mjs → docs/evidencias/luna322a/sql_aprendizaje.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
import { conversar } from '../luna31/inventario-lectura.mjs';
import { aprendizajeDe } from '../../supabase/functions/_shared/luna2924/produccion.mjs';
const M = '00000000-0000-0000-0000-000000000001', CONV = '322a0000-0000-4000-8000-0000000000a1';
const msg = (n) => `322a0000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;
const c = await conversar(['Necesito una pieza de un motor tvs', 'La muera del selector de lo cambio', 'Si', 'Pero ustedes tienen la orquillas']);
const r = { ...c.r, accion: 'aclarar', estado: { motor: c.r.estado }, intencion_luna: 'producto' };
const foto = (pieza, certeza) => [{ mensaje_id: 'foto-sim', estado: 'analizada', interpretacion: { clase: 'repuesto', es_pieza: true, pieza, familia: 'mecanismo de cambios', certeza } }];
const p1 = aprendizajeDe(r, foto('horquilla de cambios', 'media'), { messageId: 'x' });
const p2 = aprendizajeDe(r, foto('brazo selector', 'baja'), { messageId: 'x' });
const J = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const ins = (n, x) => `insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values ('${M}', '${CONV}', '${msg(n)}', '${x.tipo}', ${J(x.detalle)});`;
const lista = `(select coalesce(json_agg(json_build_object('tipo', tipo, 'veces', veces, 'estado', estado, 'pregunta', pregunta, 'motivo', motivo, 'candidatos', (select json_agg(x->>'codigo') from jsonb_array_elements(candidatos) x), 'historial', historial) order by tipo), '[]') from luna_conocimiento.preguntas where conversation_id = '${CONV}')`;
const q = `BEGIN;
create temp table _r(n text, r json);
insert into _r select 'aprobados_antes', to_json((select count(*) from luna_conocimiento.conocimientos where tenant_id = '${M}' and estado = 'aprobada'));
${readFileSync('sql/luna_322_preguntas.sql', 'utf8')}
${p1.map((x, i) => ins(i + 1, x)).join('\n')}
insert into _r select '1_primera_foto', ${lista};
${p2.map((x, i) => ins(10 + i, x)).join('\n')}
insert into _r select '2_foto_nueva_actualiza', ${lista};
update luna_conocimiento.preguntas set respuesta = '{"texto":"respuesta humana simulada (prueba)"}'::jsonb where conversation_id = '${CONV}' and tipo = 'varios_candidatos';
${p1.map((x, i) => ins(20 + i, x)).join('\n')}
insert into _r select '3_respondida_no_se_pisa', ${lista};
insert into _r select 'preguntas_de_la_prueba', to_json((select count(*) from luna_conocimiento.preguntas where conversation_id = '${CONV}'));
insert into _r select 'aprobados_despues', to_json((select count(*) from luna_conocimiento.conocimientos where tenant_id = '${M}' and estado = 'aprobada'));
insert into _r select 'aprobadas_automaticamente', to_json((select count(*) from luna_conocimiento.preguntas where conversation_id = '${CONV}' and estado <> 'pendiente'));
select json_object_agg(n, r) r from _r;
ROLLBACK;`;
const res = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q }) });
const t = await res.text(); let out; try { const j = JSON.parse(t); out = (Array.isArray(j) ? j.find((x) => x?.r) : null)?.r ?? j; } catch { out = t.slice(0, 3000); }
const doc = { modo: 'BEGIN … ROLLBACK (nada persiste)', foto: 'interpretación SIMULADA (no es una foto real)', probada: new Date().toISOString(), http: res.status,
  propuestas_js: { primera: p1, foto_nueva: p2 }, resultado_sql: out };
mkdirSync('docs/evidencias/luna322a', { recursive: true });
writeFileSync('docs/evidencias/luna322a/sql_aprendizaje.json', JSON.stringify(doc, null, 1) + '\n');
console.log(res.status, JSON.stringify(out, null, 1).slice(0, 6000));
