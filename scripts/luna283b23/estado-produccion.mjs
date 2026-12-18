// Estado de producción de Luna 2.8.3-B.2/B.3 y del piloto de caja — SOLO LECTURA.
//   node scripts/luna283b23/estado-produccion.mjs [antes|despues]
//   antes   = foto previa a publicar la B.2/B.3 (→ estado-inicial.json)
//   despues = con la B.2/B.3 publicada (→ estado-produccion.json)
// BEGIN READ ONLY … ROLLBACK por la API de administración; secretos: solo
// NOMBRES; destinatario de la auditoría: solo huella md5. Al repositorio no
// van nombres, teléfonos ni correos (los ids de usuario se muestran recortados).
// Resultado: docs/evidencias/luna283b23/estado-inicial.json | estado-produccion.json y estado-piloto-caja.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const REF = 'zdvxowpuklbypweyqqki';
const MORLA = '00000000-0000-0000-0000-000000000001';
const MOMENTO = process.argv[2] === 'antes' ? 'antes' : 'despues';
const ANTES = { auditoria: { schedule: '59 11 * * *', cmd: '8efb8b096f45068a17306404f3aa4d4f' }, destinatario_md5: '684755658ed7c461edf50cdeae58a9a8' };
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const api = (ruta, init = {}) => fetch(`https://api.supabase.com/v1/projects/${REF}${ruta}`, {
  ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
async function leer(sql) {
  const r = await api('/database/query', { method: 'POST', body: JSON.stringify({ query: `BEGIN READ ONLY;\n${sql}\n;ROLLBACK;` }) });
  const t = await r.text();
  if (!r.ok) throw new Error(`consulta falló (${r.status}): ${t.slice(0, 500)}`);
  return JSON.parse(t);
}
const corto = (u) => (u ? String(u).slice(0, 8) + '…' : null);
const hayB1 = (await leer(`select to_regclass('luna_privada.consentimiento_b1') is not null r`))[0].r;
const hayB23 = (await leer(`select to_regclass('luna_privada.b3_config') is not null r`))[0].r;
const [x] = await leer(`select
  ${hayB23 ? `(select row_to_json(c) from (select habilitada, destinatario_hash is not null destinatario_configurado, autorizado_usuario is not null usuario_autorizado, autorizacion_vence, max_mensajes, duracion_min from luna_privada.b3_config where empresa = '${MORLA}') c) prueba_interna,
  (select count(*) from luna_privada.b3_sesiones) sesiones_internas, (select count(*) from luna_privada.b3_mensajes) mensajes_internos,` : `null::json prueba_interna, 0 sesiones_internas, 0 mensajes_internos,`}
  (select count(*) from pg_trigger where tgname like 'luna283b2%') disparadores_b2,
  (select pg_get_functiondef('public.luna27_accion(uuid,text,jsonb)'::regprocedure) ~ 'Retirado en la 2\\.8\\.3-B\\.2') nota_manual_retirada,
  (select exists (select 1 from public.schema_migraciones where archivo = 'luna_seguimiento_283b23.sql')) migracion_b23,
  ${hayB23 ? `(select bool_and(not has_function_privilege(r, p.oid, 'execute')) from pg_proc p join pg_namespace s on s.oid = p.pronamespace cross join unnest(array['anon', 'authenticated']) r
     where (s.nspname = 'public' and p.proname in ('luna283b2_boton_webhook', 'luna283b3_servicio')) or (s.nspname = 'luna_privada' and (p.proname like '%\\_b2' or p.proname like 'b3\\_%' or p.proname like 'b2\\_%'))) b23_privadas,
  (select has_function_privilege('service_role', 'public.luna283b2_boton_webhook(jsonb)', 'execute')) webhook_para_service_role,` : `null::boolean b23_privadas, null::boolean webhook_para_service_role,`}
  (select count(*) from luna_privada.intentos_27) intentos_totales`);

const [e] = await leer(`select
  (select row_to_json(c) from (select modo, envio_real_autorizado, consentimiento_auto, horas_espera from luna_privada.config_27 where empresa = '${MORLA}') c) config_morla,
  (select count(*) from luna_privada.config_27 where envio_real_autorizado or modo <> 'simulacion' or consentimiento_auto) empresas_fuera_de_simulacion,
  (select coalesce(jsonb_agg(tenant_id), '[]'::jsonb) from public.config_empresa where feat_luna_vinculacion_caja) empresas_caja,
  (select row_to_json(p) from (select estado, dias, inicio, fin, inicio at time zone 'America/Santo_Domingo' inicio_local,
      fin at time zone 'America/Santo_Domingo' fin_local, luna_privada.piloto_283(empresa) j from luna_privada.piloto_caja_283 where empresa = '${MORLA}') p) piloto,
  (select count(*) from luna_privada.piloto_caja_283 where empresa <> '${MORLA}') pilotos_fuera_de_morla,
  (select coalesce(jsonb_agg(jsonb_build_object('usuario', x.usuario, 'id_interno', x.id, 'nombre', pr.full_name, 'incorporado_en', x.incorporado_en,
      'ventas_ver_editar', exists (select 1 from public.user_module_permissions m where m.user_id = x.usuario and m.module_key = 'ventas' and m.can_view and m.can_edit),
      'cuenta_activa', exists (select 1 from auth.users w where w.id = x.usuario and w.deleted_at is null and (w.banned_until is null or w.banned_until <= now())))), '[]'::jsonb)
     from luna_privada.piloto_participantes_283 x left join public.profiles pr on pr.id = x.usuario where x.estado = 'activo') participantes,
  (select count(*) from luna_privada.piloto_participantes_283 x join public.profiles pr on pr.id = x.usuario
     where x.estado = 'activo' and lower(btrim(pr.full_name)) = 'caja2') caja2_participa,
  (select coalesce(jsonb_agg(jsonb_build_object('accion', accion, 'motivo', motivo, 'creado', creado, 'datos', datos) order by id), '[]'::jsonb)
     from luna_privada.piloto_historial_283 where empresa = '${MORLA}') historial,
  (select row_to_json(a) from (select
      count(*) filter (where motivo = 'busqueda') busquedas, count(*) filter (where motivo = 'seleccionada') selecciones,
      min(creado) filter (where motivo = 'busqueda') primera_busqueda, min(creado) filter (where motivo = 'seleccionada') primera_seleccion
      from luna_privada.eventos_27 where empresa = '${MORLA}' and tipo = 'caja') a) actividad_caja,
  (select row_to_json(v) from (select count(*) filter (where estado = 'vinculada') vinculadas, min(vinculado_en) primera_vinculada,
      count(*) filter (where estado = 'fallo') fallos from luna_privada.vinculos_caja_28 where empresa = '${MORLA}') v) vinculos,
  (select exists (select 1 from cron.job where jobname = 'luna-283-cierre-piloto')) programador_cierre,
  (select exists (select 1 from public.schema_migraciones where archivo = 'luna_consentimiento_283b1.sql')) migracion_b1,
  (select exists (select 1 from public.schema_migraciones where archivo = 'luna_piloto_283_caja1_activar.sql')) migracion_activacion,
  ${hayB1 ? `(select coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb) from (select empresa, simulacion, envio_real_solicitudes, captura_real from luna_privada.consentimiento_b1) c) banderas_b1,
  (select count(*) from luna_privada.b1_solicitudes where modo = 'real') solicitudes_reales,
  (select count(*) from luna_privada.b1_consentimientos where modo = 'real') consentimientos_reales_b1,
  (select count(*) from luna_privada.b1_consentimientos where not es_prueba) consentimientos_b1_no_prueba,
  (select coalesce(jsonb_agg(p.proname order by p.proname), '[]'::jsonb) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'luna_privada' and (p.proname like 'b1\\_%' or p.proname = 'cierre_piloto_283')
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) internas_ejecutables,
  (select coalesce(jsonb_agg(p.proname), '[]'::jsonb) from pg_proc p where p.proname like 'luna283b1%' and has_function_privilege('anon', p.oid, 'execute')) b1_por_anon,`
  : `null::jsonb banderas_b1, 0 solicitudes_reales, 0 consentimientos_reales_b1, 0 consentimientos_b1_no_prueba, '[]'::jsonb internas_ejecutables, '[]'::jsonb b1_por_anon,`}
  (select bool_and(has_function_privilege(r, 'luna_privada.tel_rd(text)'::regprocedure, 'execute')) from unnest(array['anon', 'authenticated', 'service_role']) r) tel_rd_ejecutable,
  (select count(*) from luna_privada.consentimientos_27) consentimientos_27,
  (select count(*) from luna_privada.consentimientos_27 where fuente_tipo = 'verificado_283') consentimientos_verificados_283,
  (select coalesce(jsonb_object_agg(estado, n), '{}'::jsonb) from (select estado, count(*) n from luna_privada.intentos_27 group by estado) x) intentos_por_estado,
  (select count(*) from public.sales_messages where raw_data->>'origen' like 'luna_seguimiento%') mensajes_de_seguimiento_en_chats,
  (select jsonb_object_agg(jobname, jsonb_build_object('horario', schedule, 'activo', active, 'cmd_md5', md5(command))) from cron.job where jobname like 'luna%') programadores,
  (select md5(decrypted_secret) from vault.decrypted_secrets where name = 'luna_morla_destino') destinatario_md5,
  (select modo from public.crm_ia_config where tenant_id = '${MORLA}' order by modo limit 1) modo_agente_normal,
  (select count(*) from luna_privada.aprobaciones_27 where revocada_en is null and usada_en is null) aprobaciones_vivas,
  (select count(*) from luna_privada.eventos_27 where tipo = 'error_tecnico' and creado > now() - interval '1 day') errores_tecnicos_24h`);

const [aud] = await leer(`select length(luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date)) largo,
  luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date) ~ 'no disponible' con_error,
  luna_privada.resumen_27_html((now() at time zone 'America/Santo_Domingo')::date) ~ 'Consentimiento por botones' con_b1`);
const rs = await api('/secrets');
if (!rs.ok) throw new Error(`no se pudo leer la lista de secretos (${rs.status})`);
const nombres = (await rs.json()).map((s) => s.name);

const c = e.config_morla || {};
const pl = e.piloto || {};
const part = e.participantes || [];
const audJob = e.programadores?.['luna-morla-auditoria-diaria'] || {};
const b1 = e.banderas_b1 || [];
const checks = {
  prueba_interna_desactivada: !x.prueba_interna || x.prueba_interna.habilitada === false,
  sin_sesiones_ni_mensajes_internos: Number(x.sesiones_internas) === 0 && Number(x.mensajes_internos) === 0,
  cero_intentos_de_envio: Number(x.intentos_totales) === 0,
  nota_manual_retirada: MOMENTO === 'antes' || x.nota_manual_retirada === true,
  disparadores_un_solo_uso: MOMENTO === 'antes' || Number(x.disparadores_b2) === 3,
  migracion_b23: MOMENTO === 'antes' ? x.migracion_b23 === false : x.migracion_b23 === true,
  funciones_b23_privadas: MOMENTO === 'antes' || (x.b23_privadas === true && x.webhook_para_service_role === true),
  piloto_fechas_sin_cambios: Date.parse(pl.inicio) === Date.parse('2026-12-17T19:24:42.417Z') && Date.parse(pl.fin) === Date.parse('2026-12-24T19:24:42.417Z'),
  modo_simulacion: c.modo === 'simulacion',
  envio_real_autorizado_false: c.envio_real_autorizado === false,
  consentimiento_auto_false: c.consentimiento_auto === false,
  horas_espera_18: Number(c.horas_espera) === 18,
  secreto_LUNA_27_ENVIO_REAL_ausente: !nombres.includes('LUNA_27_ENVIO_REAL'),
  ninguna_empresa_fuera_de_simulacion: Number(e.empresas_fuera_de_simulacion) === 0,
  caja_solo_en_morla: (e.empresas_caja || []).length === 1 && e.empresas_caja[0] === MORLA,
  piloto_activo: pl.estado === 'activo' && pl.j?.vigente === true,
  siete_dias: pl.dias === 7 && Date.parse(pl.fin) - Date.parse(pl.inicio) === 7 * 864e5,
  un_participante: part.length === 1,
  participante_es_caja1: part.length === 1 && String(part[0].nombre || '').trim().toLowerCase() === 'caja1',
  caja1_con_ventas_y_activa: part.length === 1 && part[0].ventas_ver_editar && part[0].cuenta_activa,
  caja2_no_participa: Number(e.caja2_participa) === 0,
  sin_piloto_en_otras_empresas: Number(e.pilotos_fuera_de_morla) === 0,
  programador_de_cierre: e.programador_cierre === true,
  migracion_b1: e.migracion_b1 === true,
  simulacion_botones_solo_morla: (b1.length === 1 && b1[0].empresa === MORLA && b1[0].simulacion === true),
  envio_real_solicitudes_apagado: b1.every((x) => !x.envio_real_solicitudes),
  captura_real_apagada: b1.every((x) => !x.captura_real),
  cero_solicitudes_reales: Number(e.solicitudes_reales) === 0,
  cero_consentimientos_reales_b1: Number(e.consentimientos_reales_b1) === 0,
  cero_consentimientos_verificados_283: Number(e.consentimientos_verificados_283) === 0,
  internas_no_ejecutables_por_usuarios: (e.internas_ejecutables || []).length === 0 && (e.b1_por_anon || []).length === 0,
  tel_rd_sigue_ejecutable: e.tel_rd_ejecutable === true,
  cero_envios: !e.intentos_por_estado?.enviado && Number(e.mensajes_de_seguimiento_en_chats) === 0,
  auditoria_mismo_horario: audJob.horario === ANTES.auditoria.schedule && audJob.cmd_md5 === ANTES.auditoria.cmd,
  auditoria_mismo_destinatario: e.destinatario_md5 === ANTES.destinatario_md5,
  auditoria_genera_sin_error: aud.largo > 0 && !aud.con_error,
  auditoria_incluye_b1: aud.con_b1 === true,
  agente_normal_intacto: e.modo_agente_normal === 'luna',
  sin_aprobaciones_vivas: Number(e.aprobaciones_vivas) === 0,
  sin_errores_tecnicos_de_luna_24h: Number(e.errores_tecnicos_24h) === 0,
};
const ok = Object.values(checks).every(Boolean);
const act = e.actividad_caja || {};
const vin = e.vinculos || {};
const etapas = {
  configurado: true, activo: pl.estado === 'activo', participante_autorizado: part.length === 1,
  primer_uso_registrado: !!act.primera_busqueda, primera_cotizacion_seleccionada: !!act.primera_seleccion,
  primera_venta_vinculada: !!vin.primera_vinculada, piloto_completado: pl.estado === 'finalizado',
};
const dir = 'docs/evidencias/luna283b23';
mkdirSync(dir, { recursive: true });
const participantes = part.map((x) => ({ ...x, usuario: corto(x.usuario), id_interno: corto(x.id_interno), nombre: x.nombre }));
writeFileSync(`${dir}/${MOMENTO === 'antes' ? 'estado-inicial' : 'estado-produccion'}.json`, JSON.stringify({
  generado: new Date().toISOString(), metodo: 'API de administración, BEGIN READ ONLY … ROLLBACK; secretos: solo nombres; destinatario: solo huella',
  momento: MOMENTO, checks, veredicto: ok ? 'OK: WhatsApp en simulación, nada real encendido; caja solo en Morla con caja1; auditoría sin cambios' : 'REVISAR: alguna condición no se cumple',
  ...e, ...x, participantes, historial: undefined, destinatario_md5: undefined, destinatario_sin_cambios: checks.auditoria_mismo_destinatario,
  auditoria_diaria_en_solo_lectura: aud }, null, 2) + '\n');
writeFileSync(`${dir}/estado-piloto-caja.json`, JSON.stringify({ generado: new Date().toISOString(), fuente: 'producción, solo lectura',
  piloto: pl, participantes, etapas, actividad_caja: act, vinculos: vin,
  nota: 'Activación técnica ≠ uso: «primer uso registrado» solo es verdadero cuando caja1 busque por primera vez.' }, null, 2) + '\n');
console.log(JSON.stringify({ checks, etapas, veredicto: ok ? 'OK' : 'REVISAR' }, null, 1));
if (!ok) process.exit(1);
