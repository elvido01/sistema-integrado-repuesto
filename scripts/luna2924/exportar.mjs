// Luna 2.9.2.4 — exporta lo que pasó EN PRODUCCIÓN (solo lectura, transacción READ ONLY, sin IA).
// Agregados de luna_prod + muestra de comparaciones sombra/anterior SIN datos personales.
//   node scripts/luna2924/exportar.mjs
import { leerToken } from '../secretoLocal.mjs';
import { sinDatosPersonales } from '../../supabase/functions/_shared/luna2922/contexto.mjs';
import { guardar } from './evidencia.mjs';

const REF = 'zdvxowpuklbypweyqqki', MORLA = '00000000-0000-0000-0000-000000000001';
const token = leerToken('SUPABASE_ACCESS_TOKEN');
async function leer(sql) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `BEGIN;\nSET TRANSACTION READ ONLY;\n${sql};\nCOMMIT;` }) });
  if (!r.ok) throw new Error('lectura HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return (await r.json())?.[0]?.r;
}
const limpio = (t, n = 400) => (t == null ? null : sinDatosPersonales(String(t)).replace(/\s+/g, ' ').slice(0, n));

const r = await leer(`select jsonb_build_object(
  'config', (select to_jsonb(c) - 'actualizado_por' from luna_prod.config c where tenant_id = '${MORLA}'),
  'otras_empresas_habilitadas', (select count(*) from luna_prod.config where tenant_id <> '${MORLA}'),
  'eventos', (select jsonb_agg(jsonb_build_object('tipo', tipo, 'de', de, 'a', a, 'porcentaje', porcentaje, 'motivo', motivo, 'detalle', detalle, 'creado_en', creado_en) order by creado_en) from luna_prod.eventos),
  'decisiones', (select jsonb_build_object('total', count(*), 'por_modo', (select jsonb_object_agg(modo, n) from (select modo, count(*) n from luna_prod.decisiones group by 1) x),
      'por_accion', (select jsonb_object_agg(modo || ':' || coalesce(accion, 'error'), n) from (select modo, accion, count(*) n from luna_prod.decisiones group by 1, 2) x),
      'enviadas', count(*) filter (where enviado), 'errores', count(*) filter (where error is not null), 'no_enviadas_nuevo', count(*) filter (where modo = 'nuevo' and not enviado and texto is not null),
      'supervisor_sustituyo', count(*) filter (where (supervisor->>'texto_sustituido')::boolean), 'supervisor_bloqueo', count(*) filter (where (supervisor->>'propuesta_autorizada')::boolean is false),
      'con_busqueda', count(*) filter (where jsonb_array_length(coalesce(busquedas, '[]'::jsonb)) > 0), 'con_foto', count(*) filter (where jsonb_array_length(coalesce(fotos, '[]'::jsonb)) > 0),
      'con_compromisos', count(*) filter (where jsonb_array_length(coalesce(compromisos, '[]'::jsonb)) > 0),
      'ms_mediana', percentile_cont(0.5) within group (order by ms), 'ms_p90', percentile_cont(0.9) within group (order by ms),
      'conversaciones', count(distinct conversation_id), 'primera', min(creado_en), 'ultima', max(creado_en)) from luna_prod.decisiones),
  'errores', (select jsonb_agg(jsonb_build_object('modo', modo, 'error', error, 'creado_en', creado_en) order by creado_en) from luna_prod.decisiones where error is not null),
  'consumo', (select jsonb_agg(to_jsonb(c) - 'tenant_id' order by dia, modo) from luna_prod.consumo c),
  'avisos', (select count(*) from luna_prod.avisos), 'avisos_repetidos', (select count(*) from (select conversation_id, aviso_id from luna_prod.avisos group by 1, 2 having count(*) > 1) x),
  'aprendizaje', (select jsonb_object_agg(tipo, n) from (select tipo, count(*) n from luna_prod.aprendizaje group by 1) x),
  'conversaciones', (select jsonb_build_object('total', count(*), 'nuevo', count(*) filter (where asignado = 'nuevo'), 'anterior', count(*) filter (where asignado = 'anterior'),
      'con_memoria', count(*) filter (where estado is not null), 'con_memoria_sombra', count(*) filter (where estado_sombra is not null), 'pendientes', count(*) filter (where pendiente_decision is not null),
      'candados_vivos', count(*) filter (where bloqueo_hasta > now())) from luna_prod.conversaciones),
  'mensajes_duplicados_nuevo', (select count(*) from (select conversation_id, message_text from public.sales_messages where tenant_id = '${MORLA}' and raw_data->>'motor' = 'luna-2924'
      group by 1, 2, date_trunc('minute', created_at) having count(*) > 1) x),
  'mensajes_enviados_nuevo', (select count(*) from public.sales_messages where tenant_id = '${MORLA}' and raw_data->>'motor' = 'luna-2924'),
  'muestra', (select jsonb_agg(x order by x.creado_en desc) from (select d.creado_en, d.modo, d.accion, d.enviado, d.texto, d.resumen_interno, d.motor_anterior, d.costo_usd, d.ms, d.correcciones,
      d.busquedas, c.platform as canal
      from luna_prod.decisiones d left join public.sales_conversations c on c.id = d.conversation_id order by d.creado_en desc limit 60) x),
  'agente_anterior_mismo_periodo', (select jsonb_object_agg(decision, n) from (select decision, count(*) n from public.crm_agente_acciones
      where tenant_id = '${MORLA}' and created_at >= coalesce((select min(creado_en) from luna_prod.eventos where tipo = 'cambio'), now()) group by 1) x)
) r`);

// 23/12/2026 (2.9.2.5): la evidencia NO guarda textos de conversaciones reales (ni anonimizados): solo campos
// estructurados y marcas calculadas aquí mismo.
const muestra = (r.muestra || []).map((d) => ({ cuando: d.creado_en, modo: d.modo, canal: d.canal, accion: d.accion, enviado: d.enviado,
  con_texto: !!d.texto, stryker_dos_opciones: /569[.,]97/.test(d.texto || '') && /2,?430[.,]85/.test(d.texto || ''),
  anterior: d.motor_anterior ? { decision: d.motor_anterior.decision, con_texto: !!d.motor_anterior.respuesta } : null,
  costo_usd: d.costo_usd, ms: d.ms, correcciones: d.correcciones, busquedas: (d.busquedas || []).map((b) => ({ concepto: b.k || null, estado: b.estado })) }));
// Versiones publicadas de las funciones (API de administración, solo lectura).
let funciones = null;
try {
  const rf = await fetch(`https://api.supabase.com/v1/projects/${REF}/functions`, { headers: { Authorization: `Bearer ${token}` } });
  if (rf.ok) funciones = (await rf.json()).filter((x) => ['crm-agente', 'luna-laboratorio', 'zernio-webhook'].includes(x.slug))
    .map((x) => ({ slug: x.slug, version: x.version, estado: x.status, verify_jwt: x.verify_jwt, actualizada: new Date(x.updated_at).toISOString() }));
} catch { funciones = null; }
const salida = { ...r, muestra, funciones, consultado: new Date().toISOString(), fuente: 'producción (luna_prod), lectura en transacción READ ONLY' };
guardar('produccion-estado.json', salida);
const d = r.decisiones || {};
console.log(JSON.stringify({ motor: r.config?.motor, porcentaje: r.config?.porcentaje, decisiones: d.total, por_modo: d.por_modo, por_accion: d.por_accion, errores: d.errores, enviadas: d.enviadas, avisos: r.avisos,
  avisos_repetidos: r.avisos_repetidos, duplicados: r.mensajes_duplicados_nuevo, consumo: r.consumo, eventos: (r.eventos || []).map((e) => e.tipo + (e.a ? '→' + e.a : '')) }, null, 1));
