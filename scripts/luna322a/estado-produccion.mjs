// Luna 3.2.2-A — foto del estado de PRODUCCIÓN (solo lectura). node scripts/luna322a/estado-produccion.mjs antes|despues
// → docs/evidencias/luna322a/estado_produccion_<antes|despues>.json. Sin claves en la salida.
import { writeFileSync } from 'node:fs';
import { sql } from '../luna2923c/nube.mjs';
import { leerToken } from '../secretoLocal.mjs';
const cual = process.argv[2];
if (!['antes', 'despues'].includes(cual)) throw new Error('uso: antes|despues');
const E = '00000000-0000-0000-0000-000000000001';
const uno = async (c) => (await sql(`select (${c}) r`))[0].r;
const prod = await uno(`select jsonb_build_object(
  'config', (select jsonb_agg(jsonb_build_object('tenant', case when tenant_id = '${E}' then 'Repuestos Morla' else 'otra' end, 'motor', motor, 'porcentaje', porcentaje, 'canales', canales, 'conocimiento_modo', conocimiento_modo, 'conocimiento_activo', conocimiento_activo)) from luna_prod.config),
  'reales_aprobados', luna_conocimiento._reales_aprobados('${E}'),
  'conocimientos', (select jsonb_object_agg(estado, n) from (select estado, count(*) n from luna_conocimiento.conocimientos where tenant_id = '${E}' group by 1) x),
  'compatibilidades', (select jsonb_object_agg(estado, n) from (select estado, count(*) n from luna_conocimiento.compatibilidades where tenant_id = '${E}' group by 1) x),
  'utilizaciones', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = '${E}'),
  'conflictos_abiertos', (select count(*) from luna_conocimiento.conflictos where tenant_id = '${E}' and estado = 'abierto'),
  'preguntas_pendientes', (select jsonb_agg(jsonb_build_object('id', left(id::text, 8), 'tipo', tipo, 'estado', estado, 'veces', veces) order by creado_en) from luna_conocimiento.preguntas where tenant_id = '${E}' and estado in ('pendiente', 'en_revision')),
  'presupuesto_lab', (select jsonb_build_object('limite', limite_usd, 'gastado_conservador', gastado_usd, 'gastado_oficial', gastado_oficial_usd, 'llamadas', llamadas) from luna_lab.presupuestos where etapa = '2.9.2.3-C'),
  'seguimientos_automaticos_cron', (select count(*) from cron.job where active and (jobname ilike '%seguim%' or command ilike '%seguimiento%')),
  'auditoria_diaria', (select jsonb_build_object('cron', schedule, 'activa', active) from cron.job where jobname = 'luna-morla-auditoria-diaria'),
  'contacto_modo', (select jsonb_object_agg(modo, n) from (select modo, count(*) n from luna_prod.contacto_modo where tenant_id = '${E}' group by 1) x),
  'migraciones_32', (select jsonb_agg(archivo order by archivo) from public.schema_migraciones where archivo like '%32%' and archivo like 'luna%'),
  'columna_auditoria_en_produccion', (select count(*) from information_schema.columns where table_schema = 'luna_prod' and table_name = 'decisiones' and column_name = 'auditoria_busqueda'),
  'columna_historial_en_produccion', (select count(*) from information_schema.columns where table_schema = 'luna_conocimiento' and table_name = 'preguntas' and column_name = 'historial'),
  'guardar_con_auditoria', (select position('auditoria_busqueda' in pg_get_functiondef('public.luna_prod_guardar(uuid,uuid,jsonb,jsonb)'::regprocedure)) > 0),
  'versiones_decisiones_7d', (select jsonb_object_agg(v, n) from (select split_part(version, ' ', 1) v, count(*) n from luna_prod.decisiones where creado_en > now() - interval '7 days' group by 1) x),
  'lab_tipos_32', (select pg_get_constraintdef(oid) like '%visual32%' from pg_constraint where conname = 'examenes_tipo_check')
)`);
// Versión de las funciones que atienden clientes (para probar que no se publicaron).
const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/functions', { headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}` } });
const fns = r.ok ? await r.json() : [];
const funciones = Object.fromEntries(fns.filter((f) => ['crm-agente', 'whatsapp-webhook', 'luna-laboratorio', 'crm-seguimiento'].includes(f.slug) || /crm|luna|whatsapp/.test(f.slug))
  .map((f) => [f.slug, { version: f.version, actualizada: f.updated_at ? new Date(f.updated_at).toISOString() : null, estado: f.status }]));
const salida = { leido: new Date().toISOString(), momento: cual, ...prod, funciones };
writeFileSync(`docs/evidencias/luna322a/estado_produccion_${cual}.json`, JSON.stringify(salida, null, 1));
console.log(JSON.stringify({ config: prod.config, presupuesto: prod.presupuesto_lab, crm_agente: funciones['crm-agente'], lab: funciones['luna-laboratorio'] }));
