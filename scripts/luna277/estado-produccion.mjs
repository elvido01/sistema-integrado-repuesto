// Estado de producción de Luna 2.7.7 — SOLO LECTURA.
//   node scripts/luna277/estado-produccion.mjs
// Consultas en BEGIN READ ONLY … ROLLBACK por la API de administración, y la
// lista de NOMBRES de secretos de las funciones (nunca sus valores).
// Resultado: docs/evidencias/luna277/estado-produccion.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const REF = 'zdvxowpuklbypweyqqki';
const MORLA = '00000000-0000-0000-0000-000000000001';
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

const [estado] = await leer(`select
  (select row_to_json(c) from (select modo, envio_real_autorizado, horas_espera, limite_diario, version
     from luna_privada.config_27 where empresa = '${MORLA}') c) config_morla,
  (select count(*) from luna_privada.config_27 where envio_real_autorizado or modo <> 'simulacion') empresas_fuera_de_simulacion,
  (select coalesce(jsonb_object_agg(estado, n), '{}'::jsonb) from (select estado, count(*) n from luna_privada.intentos_27 group by estado) x) intentos_por_estado,
  (select count(*) from public.sales_messages where raw_data->>'origen' = 'luna_seguimiento_27') mensajes_de_seguimiento_en_chats,
  (select count(*) from luna_privada.consentimientos_27) consentimientos,
  (select count(*) from luna_privada.aprobaciones_27) aprobaciones,
  (select count(*) from luna_privada.vinculos_venta_27) vinculos_venta,
  (select coalesce(jsonb_object_agg(estado, n), '{}'::jsonb) from (select estado, count(*) n from luna_privada.oportunidades_27 group by estado) x) oportunidades_por_estado,
  (select count(*) from luna_privada.oportunidades_27 where ficha is null) oportunidades_sin_ficha,
  (select jsonb_object_agg(jobname, jsonb_build_object('horario', schedule, 'activo', active)) from cron.job where jobname like 'luna%') programadores,
  (select coalesce(jsonb_agg(jsonb_build_object('job', j.jobname, 'estado', d.status, 'inicio', d.start_time) order by d.start_time desc), '[]'::jsonb)
     from (select * from cron.job_run_details where jobid in (select jobid from cron.job where jobname like 'luna%')
            order by start_time desc limit 12) d join cron.job j on j.jobid = d.jobid) ultimas_corridas,
  (select modo from public.crm_ia_config where tenant_id = '${MORLA}' order by modo limit 1) modo_agente_normal,
  (select count(*) from pg_proc where proname like '%277%') funciones_277,
  (select pg_get_function_identity_arguments(oid) from pg_proc where proname = 'luna27_panel' order by oid limit 1) panel_args`);

// La auditoría diaria se puede generar dentro de una transacción de SOLO LECTURA:
// si escribiera algo, PostgreSQL la abortaría.
const [aud] = await leer(`select length(luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date)) largo,
  luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date) ~ 'no disponible' con_error`);

const rs = await api('/secrets');
if (!rs.ok) throw new Error(`no se pudo leer la lista de secretos (${rs.status})`);
const nombres = (await rs.json()).map((s) => s.name);

const salida = {
  generado: new Date().toISOString(),
  metodo: 'API de administración, BEGIN READ ONLY … ROLLBACK; secretos: solo nombres',
  llaves: {
    config_modo: estado.config_morla?.modo,
    config_envio_real_autorizado: estado.config_morla?.envio_real_autorizado,
    secreto_LUNA_27_ENVIO_REAL_presente: nombres.includes('LUNA_27_ENVIO_REAL'),
  },
  ...estado,
  auditoria_diaria_en_solo_lectura: { genera_html: aud.largo > 0, largo: aud.largo, muestra_error: aud.con_error },
};
const ok = salida.llaves.config_modo === 'simulacion' && salida.llaves.config_envio_real_autorizado === false
  && !salida.llaves.secreto_LUNA_27_ENVIO_REAL_presente && Number(estado.empresas_fuera_de_simulacion) === 0
  && Number(estado.mensajes_de_seguimiento_en_chats) === 0 && !estado.intentos_por_estado.enviado
  && estado.modo_agente_normal === 'luna';
salida.veredicto = ok ? 'SIMULACIÓN: tres llaves apagadas, cero envíos reales, agente normal intacto' : 'REVISAR: alguna condición no se cumple';
mkdirSync('docs/evidencias/luna277', { recursive: true });
writeFileSync('docs/evidencias/luna277/estado-produccion.json', JSON.stringify(salida, null, 2) + '\n');
console.log(JSON.stringify(salida, null, 1));
if (!ok) process.exit(1);
