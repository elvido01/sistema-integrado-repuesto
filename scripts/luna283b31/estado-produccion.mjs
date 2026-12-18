// Estado de producción durante la 2.8.3-B.3.1 — SOLO LECTURA (BEGIN READ ONLY … ROLLBACK).
//   node scripts/luna283b31/estado-produccion.mjs
// La B.3.1 NO está publicada: se verifica que producción siga segura (laboratorio
// apagado, sin destinatario, WhatsApp en simulación, piloto de caja1 y auditoría
// sin cambios, Edge Functions en sus versiones anteriores). Secretos: solo NOMBRES.
// Al repositorio no van teléfonos, correos ni ids completos.
// Resultado: docs/evidencias/luna283b31/estado-produccion.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const REF = 'zdvxowpuklbypweyqqki';
const MORLA = '00000000-0000-0000-0000-000000000001';
const ANTES = { auditoria: { schedule: '59 11 * * *', cmd: '8efb8b096f45068a17306404f3aa4d4f' }, destinatario_md5: '684755658ed7c461edf50cdeae58a9a8',
  piloto: { inicio: '2026-12-17T19:24:42.417Z', fin: '2026-12-24T19:24:42.417Z' }, funciones: { 'luna-prueba-interna': 1, 'zernio-webhook': 21 } };
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const api = (ruta, init = {}) => fetch(`https://api.supabase.com/v1/projects/${REF}${ruta}`, {
  ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
async function leer(sql) {
  const r = await api('/database/query', { method: 'POST', body: JSON.stringify({ query: `BEGIN READ ONLY;\n${sql}\n;ROLLBACK;` }) });
  const t = await r.text();
  if (!r.ok) throw new Error(`consulta falló (${r.status}): ${t.slice(0, 500)}`);
  return JSON.parse(t);
}
const [x] = await leer(`select
  (select row_to_json(c) from (select habilitada, destinatario_hash is not null destinatario_configurado, autorizado_usuario is not null usuario_autorizado,
      autorizacion_vence from luna_privada.b3_config where empresa = '${MORLA}') c) laboratorio,
  (select count(*) from luna_privada.b3_config where habilitada) laboratorios_habilitados,
  (select count(*) from luna_privada.b3_sesiones) sesiones_internas, (select count(*) from luna_privada.b3_mensajes) mensajes_internos,
  (select count(*) from vault.secrets where name like 'luna_prueba_interna%') secretos_destinatario,
  (select exists (select 1 from public.schema_migraciones where archivo = 'luna_seguimiento_283b31.sql')) migracion_b31,
  (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'luna_privada'
     and p.proname in ('b3_mensajes_transicion', 'b3_uuid', 'b3_identidad_motivo', 'b3_invalidar_reserva', 'b3_escalar', 'b3_barrer')) funciones_b31,
  (select pg_get_functiondef('public.luna283b3_servicio(text,uuid,jsonb)'::regprocedure) ~ 'faltan_identificadores') servicio_con_contrato_b31,
  (select bool_and(not has_function_privilege(r, 'public.luna283b3_servicio(text,uuid,jsonb)', 'execute')) from unnest(array['anon', 'authenticated']) r) servicio_privado,
  (select row_to_json(c) from (select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27 where empresa = '${MORLA}') c) config_morla,
  (select count(*) from luna_privada.config_27 where envio_real_autorizado or modo <> 'simulacion' or consentimiento_auto) empresas_fuera_de_simulacion,
  (select coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb) from (select empresa = '${MORLA}' es_morla, simulacion, envio_real_solicitudes, captura_real from luna_privada.consentimiento_b1) c) banderas_b1,
  (select count(*) from luna_privada.b1_solicitudes where modo in ('real', 'interno')) solicitudes_reales_o_internas,
  (select count(*) from luna_privada.b1_consentimientos where modo in ('real', 'interno')) consentimientos_reales_o_internos,
  (select count(*) from luna_privada.intentos_27) intentos_totales,
  (select count(*) from public.sales_messages where raw_data->>'origen' like 'luna_seguimiento%') mensajes_de_seguimiento_en_chats,
  (select row_to_json(p) from (select estado, dias, inicio, fin from luna_privada.piloto_caja_283 where empresa = '${MORLA}') p) piloto,
  (select count(*) from luna_privada.piloto_caja_283 where empresa <> '${MORLA}') pilotos_fuera_de_morla,
  (select coalesce(jsonb_agg(lower(btrim(pr.full_name))), '[]'::jsonb) from luna_privada.piloto_participantes_283 p left join public.profiles pr on pr.id = p.usuario
     where p.estado = 'activo') participantes,
  (select jsonb_object_agg(jobname, jsonb_build_object('horario', schedule, 'activo', active, 'cmd_md5', md5(command))) from cron.job where jobname like 'luna%') programadores,
  (select md5(decrypted_secret) from vault.decrypted_secrets where name = 'luna_morla_destino') destinatario_md5,
  (select modo from public.crm_ia_config where tenant_id = '${MORLA}' order by modo limit 1) modo_agente_normal,
  (select count(*) from public.sales_messages m join public.sales_conversations h on h.id = m.conversation_id
     where h.tenant_id = '${MORLA}' and h.platform = 'whatsapp' and m.sender_type = 'user' and m.created_at > now() - interval '24 hours') whatsapp_entrantes_24h,
  (select count(*) from public.sales_messages m join public.sales_conversations h on h.id = m.conversation_id
     where h.tenant_id = '${MORLA}' and h.platform = 'whatsapp' and m.sender_type = 'agent' and m.created_at > now() - interval '24 hours') whatsapp_respuestas_agente_24h`);
const rs = await api('/secrets');
if (!rs.ok) throw new Error(`no se pudo leer la lista de secretos (${rs.status})`);
const nombres = (await rs.json()).map((s) => s.name);
const rf = await api('/functions');
if (!rf.ok) throw new Error(`no se pudo leer la lista de funciones (${rf.status})`);
const funciones = Object.fromEntries((await rf.json()).filter((f) => f.slug in ANTES.funciones).map((f) => [f.slug, { version: f.version, verify_jwt: f.verify_jwt, updated_at: f.updated_at }]));

const c = x.config_morla || {};
const pl = x.piloto || {};
const aud = x.programadores?.['luna-morla-auditoria-diaria'] || {};
const checks = {
  laboratorio_desactivado: Number(x.laboratorios_habilitados) === 0 && x.laboratorio?.habilitada === false,
  numero_del_propietario_no_registrado: x.laboratorio?.destinatario_configurado === false && Number(x.secretos_destinatario) === 0,
  sin_sesiones_ni_mensajes_internos: Number(x.sesiones_internas) === 0 && Number(x.mensajes_internos) === 0,
  b31_no_publicada: x.migracion_b31 === false && Number(x.funciones_b31) === 0,
  servicio_del_laboratorio_privado: x.servicio_privado === true,
  edge_functions_sin_cambios: Object.entries(ANTES.funciones).every(([k, v]) => funciones[k]?.version === v),
  modo_simulacion: c.modo === 'simulacion', envio_real_autorizado_false: c.envio_real_autorizado === false,
  consentimiento_auto_false: c.consentimiento_auto === false, horas_espera_18: Number(c.horas_espera) === 18,
  ninguna_empresa_fuera_de_simulacion: Number(x.empresas_fuera_de_simulacion) === 0,
  secreto_LUNA_27_ENVIO_REAL_ausente: !nombres.includes('LUNA_27_ENVIO_REAL'),
  botones_reales_apagados: (x.banderas_b1 || []).every((y) => !y.envio_real_solicitudes && !y.captura_real),
  cero_solicitudes_y_permisos_reales_o_internos: Number(x.solicitudes_reales_o_internas) === 0 && Number(x.consentimientos_reales_o_internos) === 0,
  cero_envios: Number(x.intentos_totales) === 0 && Number(x.mensajes_de_seguimiento_en_chats) === 0,
  piloto_caja1_fechas_sin_cambios: Date.parse(pl.inicio) === Date.parse(ANTES.piloto.inicio) && Date.parse(pl.fin) === Date.parse(ANTES.piloto.fin),
  piloto_activo_7_dias: pl.estado === 'activo' && Number(pl.dias) === 7,
  solo_caja1: JSON.stringify(x.participantes) === JSON.stringify(['caja1']),
  sin_piloto_en_otras_empresas: Number(x.pilotos_fuera_de_morla) === 0,
  auditoria_mismo_horario_y_comando: aud.horario === ANTES.auditoria.schedule && aud.cmd_md5 === ANTES.auditoria.cmd && aud.activo === true,
  auditoria_mismo_destinatario: x.destinatario_md5 === ANTES.destinatario_md5,
  agente_normal_intacto: x.modo_agente_normal === 'luna',
  whatsapp_recibe: Number(x.whatsapp_entrantes_24h) > 0,
};
const ok = Object.values(checks).every(Boolean);
mkdirSync('docs/evidencias/luna283b31', { recursive: true });
writeFileSync('docs/evidencias/luna283b31/estado-produccion.json', JSON.stringify({
  generado: new Date().toISOString(), metodo: 'API de administración, BEGIN READ ONLY … ROLLBACK; secretos: solo nombres; destinatario de la auditoría: solo comparación de huella',
  checks, veredicto: ok ? 'OK: laboratorio apagado y sin número, B.3.1 no publicada, WhatsApp en simulación, caja1 y auditoría sin cambios' : 'REVISAR',
  ...x, destinatario_md5: undefined, funciones_edge: funciones }, null, 2) + '\n');
console.log(JSON.stringify({ checks, veredicto: ok ? 'OK' : 'REVISAR' }, null, 1));
if (!ok) process.exit(1);
