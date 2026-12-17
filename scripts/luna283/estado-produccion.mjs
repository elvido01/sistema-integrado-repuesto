// Estado de producción de Luna 2.8.3-A/B — SOLO LECTURA.
//   node scripts/luna283/estado-produccion.mjs [antes|despues]
//   antes   = foto previa a publicar (caja apagada en todas)
//   despues = con la 2.8.3 publicada: caja SOLO en Morla, piloto con acceso restringido
// Consultas en BEGIN READ ONLY … ROLLBACK por la API de administración y la
// lista de NOMBRES de secretos (nunca sus valores). El destinatario de la
// auditoría se compara por huella md5, sin leerlo ni escribirlo.
// Resultado: docs/evidencias/luna283ab/estado-produccion[-antes].json
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const REF = 'zdvxowpuklbypweyqqki';
const MORLA = '00000000-0000-0000-0000-000000000001';
const MOMENTO = process.argv[2] === 'antes' ? 'antes' : 'despues';
// Foto tomada ANTES de publicar (15/12/2026, lectura): no debe cambiar.
const ANTES = {
  auditoria: { schedule: '59 11 * * *', cmd: '8efb8b096f45068a17306404f3aa4d4f' },
  destinatario_md5: '684755658ed7c461edf50cdeae58a9a8',
};
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const api = (ruta, init = {}) => fetch(`https://api.supabase.com/v1/projects/${REF}${ruta}`, {
  ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
});
async function leer(sql) {
  const r = await api('/database/query', { method: 'POST', body: JSON.stringify({ query: `BEGIN READ ONLY;\n${sql}\n;ROLLBACK;` }) });
  const t = await r.text();
  if (!r.ok) throw new Error(`consulta falló (${r.status}): ${t.slice(0, 500)}`);
  return JSON.parse(t);
}

const [e] = await leer(`select
  (select row_to_json(c) from (select modo, envio_real_autorizado, consentimiento_auto, horas_espera, solo_plantillas_sistema,
      limite_diario, version, deteccion_desde, revocacion_desde from luna_privada.config_27 where empresa = '${MORLA}') c) config_morla,
  (select count(*) from luna_privada.config_27 where envio_real_autorizado or modo <> 'simulacion' or consentimiento_auto) empresas_fuera_de_simulacion,
  (select count(*) from public.config_empresa where feat_luna_vinculacion_caja) empresas_con_caja_activa,
  (select coalesce(jsonb_agg(tenant_id), '[]'::jsonb) from public.config_empresa where feat_luna_vinculacion_caja) empresas_caja,
  (select exists (select 1 from public.schema_migraciones where archivo = 'luna_seguimiento_283.sql')) migracion_283_registrada,
  (select count(*) from pg_trigger where tgname = 'luna283_aprobacion_respuesta') disparador_283,
  (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'luna_privada') and p.proname like '%283%') funciones_283,
  (select provolatile from pg_proc where proname = 'luna28_caja_buscar') volatilidad_busqueda,
  (select coalesce(jsonb_agg(p.proname order by p.proname), '[]'::jsonb) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname like 'luna283\\_%' and has_function_privilege('anon', p.oid, 'execute')) luna283_ejecutables_por_anon,
  ${MOMENTO === 'antes' ? 'null::jsonb pilotos, null::int participantes_activos, null::int participantes_fuera_de_morla,' : `(select coalesce(jsonb_agg(jsonb_build_object('empresa', empresa, 'estado', estado, 'inicio', inicio, 'fin', fin, 'dias', dias)), '[]'::jsonb) from luna_privada.piloto_caja_283) pilotos,
  (select count(*) from luna_privada.piloto_participantes_283 where estado = 'activo') participantes_activos,
  (select count(*) from luna_privada.piloto_participantes_283 where estado = 'activo' and empresa <> '${MORLA}') participantes_fuera_de_morla,`}
  (select count(*) from pg_trigger where tgname = 'luna28_bandera_caja') disparador_bandera,
  (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'version', version, 'estado', estado) order by id), '[]'::jsonb)
     from luna_privada.plantillas_28 where origen = 'sistema') plantillas_sistema,
  (select count(*) from luna_privada.plantillas_28 where origen = 'empresa' and estado = 'aprobada') plantillas_empresa_aprobadas,
  (select coalesce(jsonb_object_agg(estado, n), '{}'::jsonb) from (select estado, count(*) n from luna_privada.intentos_27 group by estado) x) intentos_por_estado,
  (select count(*) from public.sales_messages where raw_data->>'origen' like 'luna_seguimiento%') mensajes_de_seguimiento_en_chats,
  (select count(*) from luna_privada.consentimientos_27) consentimientos,
  (select count(*) from luna_privada.revocaciones_28) revocaciones_detectadas,
  (select coalesce(jsonb_object_agg(modo, n), '{}'::jsonb) from (select modo, count(*) n from luna_privada.solicitudes_consentimiento_28 group by modo) x) solicitudes_permiso,
  (select count(*) from luna_privada.vinculos_caja_28) vinculos_caja,
  (select coalesce(jsonb_object_agg(estado, n), '{}'::jsonb) from (select estado, count(*) n from luna_privada.oportunidades_27 group by estado) x) oportunidades_por_estado,
  (select coalesce(jsonb_object_agg(coalesce(clase_cotizacion, 'sin_clase'), n), '{}'::jsonb)
     from (select clase_cotizacion, count(*) n from luna_privada.oportunidades_27 group by 1) x) oportunidades_por_clase,
  (select jsonb_object_agg(jobname, jsonb_build_object('horario', schedule, 'activo', active, 'cmd_md5', md5(command))) from cron.job where jobname like 'luna%') programadores,
  (select coalesce(jsonb_agg(jsonb_build_object('job', j.jobname, 'estado', d.status, 'inicio', d.start_time) order by d.start_time desc), '[]'::jsonb)
     from (select * from cron.job_run_details where jobid in (select jobid from cron.job where jobname like 'luna%')
            order by start_time desc limit 8) d join cron.job j on j.jobid = d.jobid) ultimas_corridas,
  (select md5(decrypted_secret) from vault.decrypted_secrets where name = 'luna_morla_destino') destinatario_md5,
  (select modo from public.crm_ia_config where tenant_id = '${MORLA}' order by modo limit 1) modo_agente_normal,
  (select modelo from public.crm_agente_acciones where tenant_id = '${MORLA}' and modelo is not null order by created_at desc limit 1) ultimo_modelo_agente,
  (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'luna_privada')
     and (p.proname like 'luna28\\_%' or p.proname like '%\\_28' or p.proname like '%\\_281')) funciones_28,
  (select coalesce(jsonb_agg(p.proname order by p.proname), '[]'::jsonb) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname like 'luna28\\_%' and has_function_privilege('anon', p.oid, 'execute')) luna28_ejecutables_por_anon,
  (select exists (select 1 from public.schema_migraciones where archivo = 'luna_seguimiento_2812.sql')) migracion_registrada,
  (select exists (select 1 from public.schema_migraciones where archivo = 'luna_seguimiento_2821.sql')) migracion_2821_registrada,
  (select count(*) from pg_trigger where tgname like 'luna2821%') disparadores_2821,
  (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'luna_privada')
     and p.proname like '%2821%') funciones_2821,
  (select coalesce(jsonb_agg(p.proname order by p.proname), '[]'::jsonb) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname in ('luna2821_ultimo_control', 'luna27_reservar', 'luna27_preparar')
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) envio_ejecutable_por_usuarios,
  (select count(*) from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null) aprobaciones_vivas,
  (select count(*) from luna_privada.suspensiones_2821) suspensiones,
  (select count(*) from luna_privada.preferencias_canal_2821) preferencias_canal,
  (select count(*) from luna_privada.eventos_27 where tipo = 'error_tecnico' and creado > now() - interval '1 day') errores_tecnicos_24h`);

const [aud] = await leer(`select length(luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date)) largo,
  luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date) ~ 'no disponible' con_error`);
const rs = await api('/secrets');
if (!rs.ok) throw new Error(`no se pudo leer la lista de secretos (${rs.status})`);
const nombres = (await rs.json()).map((s) => s.name);

const c = e.config_morla || {};
const audJob = e.programadores?.['luna-morla-auditoria-diaria'] || {};
const checks = {
  modo_simulacion: c.modo === 'simulacion',
  envio_real_autorizado_false: c.envio_real_autorizado === false,
  consentimiento_auto_false: c.consentimiento_auto === false,
  horas_espera_18: Number(c.horas_espera) === 18,
  secreto_LUNA_27_ENVIO_REAL_ausente: !nombres.includes('LUNA_27_ENVIO_REAL'),
  ninguna_empresa_fuera_de_simulacion: Number(e.empresas_fuera_de_simulacion) === 0,
  caja_segun_momento: MOMENTO === 'antes' ? Number(e.empresas_con_caja_activa) === 0
    : (Number(e.empresas_con_caja_activa) === 1 && (e.empresas_caja || [])[0] === MORLA),
  piloto_solo_en_morla: MOMENTO === 'antes' || ((e.pilotos || []).length === 1 && e.pilotos[0].empresa === MORLA),
  sin_participantes_fuera_de_morla: MOMENTO === 'antes' || Number(e.participantes_fuera_de_morla) === 0,
  migracion_283: MOMENTO === 'antes' ? e.migracion_283_registrada === false : e.migracion_283_registrada === true,
  disparador_respuesta_posterior: MOMENTO === 'antes' || Number(e.disparador_283) === 1,
  anon_no_ejecuta_283: (e.luna283_ejecutables_por_anon || []).length === 0,
  disparador_de_la_bandera: Number(e.disparador_bandera) === 1,
  solo_plantillas_sistema: c.solo_plantillas_sistema === true,
  cuatro_plantillas_sistema: (e.plantillas_sistema || []).length === 4 && e.plantillas_sistema.every((p) => p.estado === 'aprobada'),
  cero_envios: !e.intentos_por_estado?.enviado && Number(e.mensajes_de_seguimiento_en_chats) === 0,
  auditoria_mismo_horario: audJob.horario === ANTES.auditoria.schedule && audJob.cmd_md5 === ANTES.auditoria.cmd,
  auditoria_mismo_destinatario: e.destinatario_md5 === ANTES.destinatario_md5,
  auditoria_genera_sin_error: aud.largo > 0 && !aud.con_error,
  agente_normal_intacto: e.modo_agente_normal === 'luna',
  anon_no_ejecuta_caja: (e.luna28_ejecutables_por_anon || []).length === 0,
  migracion_2821_registrada: e.migracion_2821_registrada === true,
  disparadores_2821_instalados: Number(e.disparadores_2821) === 3,
  envio_solo_para_el_servidor: (e.envio_ejecutable_por_usuarios || []).length === 0,
  sin_aprobaciones_vivas: Number(e.aprobaciones_vivas) === 0,
  sin_errores_tecnicos_de_luna_24h: Number(e.errores_tecnicos_24h) === 0,
};
const ok = Object.values(checks).every(Boolean);
const salida = {
  generado: new Date().toISOString(),
  metodo: 'API de administración, BEGIN READ ONLY … ROLLBACK; secretos: solo nombres; destinatario: solo huella',
  momento: MOMENTO,
  checks, veredicto: ok ? (MOMENTO === 'antes' ? 'ANTES de publicar: simulación, caja apagada, cero envíos' : 'SEGUIMIENTO EN SIMULACIÓN (llaves apagadas, cero envíos); CAJA solo en Morla con piloto restringido; auditoría y agente normal sin cambios') : 'REVISAR: alguna condición no se cumple',
  ...e, destinatario_md5: undefined, destinatario_sin_cambios: checks.auditoria_mismo_destinatario,
  auditoria_diaria_en_solo_lectura: { largo: aud.largo, muestra_error: aud.con_error },
};
mkdirSync('docs/evidencias/luna283ab', { recursive: true });
writeFileSync(`docs/evidencias/luna283ab/estado-produccion${MOMENTO === 'antes' ? '-antes' : ''}.json`, JSON.stringify(salida, null, 2) + '\n');
console.log(JSON.stringify({ checks, veredicto: salida.veredicto }, null, 1));
if (!ok) process.exit(1);
