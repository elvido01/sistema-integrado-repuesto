// Luna 2.9.2.5 — estado de PRODUCCIÓN después de publicar (solo lectura, transacción READ ONLY). Sin textos de
// conversaciones: solo conteos y campos estructurados. Escribe en docs/evidencias/luna2925/: estado-final.json,
// despliegue.json, costos.json, derivaciones.json, duplicados.json, oportunidades.json, reales.json.
//   node scripts/luna2925/exportar.mjs
import { writeFileSync, readFileSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const DIR = 'docs/evidencias/luna2925/';
const MORLA = '00000000-0000-0000-0000-000000000001', REF = 'zdvxowpuklbypweyqqki';
const token = leerToken('SUPABASE_ACCESS_TOKEN');
// Hora de instalación de 2.9.2.5 (registro de migraciones) = desde cuándo se cuentan los resultados reales.
const q = `select jsonb_build_object(
  'instalado', (select min(ejecutado_at) from public.schema_migraciones where archivo = 'luna_2925_privacidad.sql'),
  'config', (select jsonb_build_object('motor', motor, 'porcentaje', porcentaje, 'canales', canales, 'contexto_activo', contexto_activo, 'tope_usd_dia', tope_usd_dia, 'actualizado_en', actualizado_en) from luna_prod.config where tenant_id = '${MORLA}'),
  'otras_empresas_con_motor', (select count(*) from luna_prod.config where tenant_id <> '${MORLA}'),
  'seguimientos_27', (select jsonb_object_agg(empresa, jsonb_build_object('modo', modo, 'envio_real_autorizado', envio_real_autorizado, 'pausa', pausa)) from luna_privada.config_27),
  'auditoria_diaria', (select jsonb_agg(jsonb_build_object('job', jobname, 'horario', schedule, 'activo', active)) from cron.job where jobname ilike '%luna%audit%' or command ilike '%luna_privada.encolar%'),
  'contexto', (select jsonb_build_object('total', count(*), 'por_decision', (select jsonb_object_agg(decision, n) from (select decision, count(*) n from luna_prod.contexto where tenant_id = '${MORLA}' group by 1) x),
       'por_categoria', (select jsonb_object_agg(categoria, n) from (select categoria, count(*) n from luna_prod.contexto where tenant_id = '${MORLA}' group by 1) x),
       'por_motor', (select jsonb_object_agg(coalesce(motor, '—'), n) from (select motor, count(*) n from luna_prod.contexto where tenant_id = '${MORLA}' group by 1) x),
       'frenos', (select jsonb_object_agg(revision, n) from (select revision, count(*) n from luna_prod.contexto where tenant_id = '${MORLA}' and revision is not null group by 1) x),
       'primero', min(creado_en), 'ultimo', max(creado_en)) from luna_prod.contexto where tenant_id = '${MORLA}'),
  'modos', (select jsonb_object_agg(modo, n) from (select modo, count(*) n from luna_prod.contacto_modo where tenant_id = '${MORLA}' group by 1) x),
  'retro', (select jsonb_object_agg(tipo, n) from (select tipo, count(*) n from luna_prod.retro where tenant_id = '${MORLA}' group by 1) x),
  'decisiones_desde', (select jsonb_build_object('total', count(*), 'por_modo', (select jsonb_object_agg(modo, n) from (select modo, count(*) n from luna_prod.decisiones d2 where d2.tenant_id = '${MORLA}' and d2.creado_en >= (select min(ejecutado_at) from public.schema_migraciones where archivo = 'luna_2925_privacidad.sql') group by 1) x),
       'por_accion', (select jsonb_object_agg(coalesce(accion, 'error'), n) from (select accion, count(*) n from luna_prod.decisiones d2 where d2.tenant_id = '${MORLA}' and d2.modo = 'nuevo' and d2.creado_en >= (select min(ejecutado_at) from public.schema_migraciones where archivo = 'luna_2925_privacidad.sql') group by 1) x),
       'enviadas', count(*) filter (where enviado), 'errores', count(*) filter (where error is not null))
     from luna_prod.decisiones where tenant_id = '${MORLA}' and creado_en >= (select min(ejecutado_at) from public.schema_migraciones where archivo = 'luna_2925_privacidad.sql')),
  'acciones_agente_desde', (select jsonb_object_agg(decision, n) from (select decision, count(*) n from public.crm_agente_acciones where tenant_id = '${MORLA}' and created_at >= (select min(ejecutado_at) from public.schema_migraciones where archivo = 'luna_2925_privacidad.sql') group by 1) x),
  'avisos', (select jsonb_build_object('total', count(*), 'repetidos', count(*) - count(distinct (conversation_id, coalesce(evento, '')))) from luna_prod.avisos where tenant_id = '${MORLA}'),
  'mensajes_duplicados_nuevo', (select count(*) from (select conversation_id, message_text from public.sales_messages where tenant_id = '${MORLA}' and raw_data->>'motor' = 'luna-2924'
       and created_at > now() - interval '30 days' group by 1, 2, date_trunc('minute', created_at) having count(*) > 1) x),
  'consumo', (select jsonb_agg(jsonb_build_object('dia', dia, 'modo', modo, 'llamadas', llamadas, 'usd', round(usd, 6)) order by dia, modo) from luna_prod.consumo where tenant_id = '${MORLA}'),
  'aprendizaje_pendiente', (select jsonb_object_agg(tipo, n) from (select tipo, count(*) n from luna_prod.aprendizaje where tenant_id = '${MORLA}' and estado = 'pendiente_revision' group by 1) x),
  'laboratorio', (select row_to_json(p) from luna_lab.presupuestos p)
) as r`;
const resp = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: `BEGIN; SET TRANSACTION READ ONLY; ${q}; COMMIT;` }) });
const txt = await resp.text();
if (!resp.ok) throw new Error('consulta: ' + txt.slice(0, 400));
const r = JSON.parse(txt)[0].r;
let funciones = null;
try {
  const rf = await fetch(`https://api.supabase.com/v1/projects/${REF}/functions`, { headers: { Authorization: `Bearer ${token}` } });
  if (rf.ok) funciones = (await rf.json()).filter((x) => ['crm-agente', 'luna-laboratorio', 'zernio-webhook', 'hermes-sugerir'].includes(x.slug))
    .map((x) => ({ slug: x.slug, version: x.version, estado: x.status, verify_jwt: x.verify_jwt, actualizada: new Date(x.updated_at).toISOString() }));
} catch { funciones = null; }
const ahora = new Date().toISOString();
const g = (f, o) => writeFileSync(DIR + f, JSON.stringify({ consultado: ahora, fuente: 'producción, transacción READ ONLY, sin textos', ...o }, null, 2) + '\n');
g('estado-final.json', { ...r, funciones });
const inicial = JSON.parse(readFileSync(DIR + 'estado-inicial.json', 'utf8'));
g('despliegue.json', { funciones_antes: inicial.funciones, funciones_despues: funciones, migraciones: ['sql/luna_2925_privacidad.sql', 'sql/luna_2925_ajustes.sql'], instalado: r.instalado,
  web: 'npm run deploy (Cloudflare Pages: motoflow + repuestos-morla); ver despliegue-web en el informe' });
const real = (r.consumo || []).filter((c) => c.dia >= String(r.instalado || '').slice(0, 10));
g('costos.json', { laboratorio: r.laboratorio, limite_laboratorio_usd: 2.0, produccion_desde_2925: real, clasificacion_contexto_usd: 0,
  nota: 'el costo del laboratorio y el de producción se llevan por separado (luna_lab.presupuestos vs luna_prod.consumo); la capa de contexto no usa IA' });
g('derivaciones.json', { desde: r.instalado, por_accion_motor_nuevo: r.decisiones_desde?.por_accion || {}, avisos: r.avisos, acciones_motor_anterior: r.acciones_agente_desde || {},
  regla: 'un aviso por intervención y evento (índice único); la revisión compartida frena repetir lo mismo' });
g('duplicados.json', { mensajes_duplicados_motor_nuevo_30d: r.mensajes_duplicados_nuevo, avisos_repetidos: r.avisos?.repetidos ?? null });
g('oportunidades.json', { aprendizaje_pendiente_revision: r.aprendizaje_pendiente || {}, seguimientos: r.seguimientos_27,
  nota: 'indicador interno de oportunidades: se registran como pendiente de revisión (etapa 3.1); NO se envían seguimientos (siguen en simulación)' });
g('reales.json', { desde: r.instalado, contexto: r.contexto, decisiones: r.decisiones_desde, acciones_motor_anterior: r.acciones_agente_desde, modos: r.modos, retro: r.retro,
  suficiente: (r.contexto?.total || 0) >= 30 ? 'sí' : 'NO: todavía no hay suficientes conversaciones reales posteriores a la publicación; no se fabrican resultados ni se genera tráfico' });
console.log(JSON.stringify({ config: r.config, instalado: r.instalado, contexto: r.contexto?.total, decisiones: r.decisiones_desde?.total, seguimientos: r.seguimientos_27, funciones }, null, 1));
