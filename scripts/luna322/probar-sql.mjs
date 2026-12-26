// Luna 3.2.2 — prueba sql/luna_322_preguntas.sql SIN aplicarla: todo en BEGIN … ROLLBACK (nada persiste).
// Propuestas SINTÉTICAS (conversación y mensajes inventados, sin cliente): pregunta rica, deduplicación por huella
// (mismo caso en otro mensaje → veces + 1, no otra pregunta), pieza desconocida, privacidad (sin teléfono), y la reversión.
//   node scripts/luna322/probar-sql.mjs → docs/evidencias/luna322/sql_preguntas.json
import { readFileSync, writeFileSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';
const M = '00000000-0000-0000-0000-000000000001', CONV = '32200000-0000-4000-8000-000000000001';
const msg = (n) => `32200000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const det = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const moto = { texto: 'TVS', marca: 'TVS', modelo: null, cc: '125', estado: 'solo_marca' };
const cands = [{ codigo: '004123', descripcion: 'SELECTOR TVS 125/100 ORIGINAL' }, { codigo: '004124', descripcion: 'MUELA GANCHO FRESA (A) STRYKER/SPORT100 TVS' }, { codigo: '004125', descripcion: 'MUELA GANCHO FRESA (B) SPORT100/STRYKER125 TVS' }];
const varios = { pieza: 'Muela del selector', concepto: 'muela_cambio', moto, candidatos: cands, busquedas: [{ nivel: 'X', termino: 'muela', resultados: 2 }],
  foto: { pieza: 'la horquilla de cambios', certeza: 'media' }, motivo_duda: 'el texto y la foto sugieren piezas distintas',
  pregunta: 'Un cliente pide muela del selector para TVS 125. La foto parece mostrar la horquilla de cambios (certeza media). Encontré 004123, 004124, 004125. ¿Cuál corresponde a la pieza solicitada? ¿Cómo debo distinguirlos?' };
const ins = (n, tipo, d) => `insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values ('${M}', '${CONV}', '${msg(n)}', '${tipo}', ${det(d)});`;
const sinTx = (f) => readFileSync(f, 'utf8');
const q = `BEGIN;
${sinTx('sql/luna_322_preguntas.sql')}
create temp table _r(caso text, resultado text);
${ins(1, 'varios_candidatos', varios)}
${ins(2, 'varios_candidatos', varios)}
insert into _r select 'varios_candidatos', (select json_agg(json_build_object('tipo', tipo, 'veces', veces, 'estado', estado, 'pregunta', pregunta, 'motivo', motivo, 'candidatos', jsonb_array_length(candidatos))) from luna_conocimiento.preguntas where conversation_id = '${CONV}' and tipo = 'varios_candidatos')::text;
${ins(3, 'producto_no_encontrado', { pieza: 'la chupeta del cambio', concepto: null, moto, candidatos: [], busquedas: [], motivo_duda: 'nombre de pieza no reconocido', pregunta: 'Un cliente pide «la chupeta del cambio» para TVS 125. ¿Cómo se llama en el inventario, o no la trabajamos?' })}
insert into _r select 'pieza_desconocida', (select json_agg(json_build_object('tipo', tipo, 'veces', veces, 'pregunta', pregunta, 'motivo', motivo)) from luna_conocimiento.preguntas where conversation_id = '${CONV}' and tipo = 'producto_no_encontrado')::text;
${ins(4, 'producto_no_encontrado', { pieza: 'el tapón', concepto: null, moto: null })}
insert into _r select 'sin_pregunta_usa_la_generica', (select pregunta from luna_conocimiento.preguntas where conversation_id = '${CONV}' and message_id = '${msg(4)}');
insert into _r select 'conocimientos_creados', (select count(*)::text from luna_conocimiento.conocimientos where tenant_id = '${M}' and creado_en > now() - interval '1 minute');
insert into _r select 'aprobadas_automaticamente', (select count(*)::text from luna_conocimiento.preguntas where conversation_id = '${CONV}' and estado not in ('pendiente'));
${sinTx('sql/luna_322_preguntas_revertir.sql')}
insert into _r select 'revertida_texto_generico', (position('3.2.2' in pg_get_functiondef('luna_conocimiento._desde_aprendizaje'::regproc)) = 0)::text;
select json_agg(_r) r from _r;
ROLLBACK;`;
const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q }) });
const t = await r.text();
let casos = null; try { const j = JSON.parse(t); casos = (Array.isArray(j) ? j.find((x) => x?.r) : null)?.r ?? j; } catch { casos = t.slice(0, 2000); }
const out = { migracion: 'sql/luna_322_preguntas.sql', reversion: 'sql/luna_322_preguntas_revertir.sql', aplicada: false, probada: new Date().toISOString(), modo: 'BEGIN … ROLLBACK (nada persiste)', http: r.status, casos };
writeFileSync('docs/evidencias/luna322/sql_preguntas.json', JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1).slice(0, 3500));
