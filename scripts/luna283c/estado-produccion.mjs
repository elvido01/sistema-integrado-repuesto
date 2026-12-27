// Estado de producción durante la 2.8.3-C — SOLO LECTURA (BEGIN READ ONLY … ROLLBACK
// y GET de la lista de Edge Functions). No cambia nada; no envía nada.
//   node scripts/luna283c/estado-produccion.mjs [--guardar]
// Confirma: Luna 3.2.3-A, piloto al 50 %, solicitudes reales apagadas, CERO permisos
// reales, la 283c NO aplicada, sin cron nuevo, Edge Functions en sus versiones.
// Secretos: solo NOMBRES. Sin teléfonos ni ids completos.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const REF = 'zdvxowpuklbypweyqqki';
const MORLA = '00000000-0000-0000-0000-000000000001';
const token = leerToken('SUPABASE_ACCESS_TOKEN');
const api = (ruta, init = {}) => fetch(`https://api.supabase.com/v1/projects/${REF}${ruta}`, {
  ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });

export async function estadoProduccion() {
  const r = await api('/database/query', { method: 'POST', body: JSON.stringify({ query: `BEGIN READ ONLY;
select
  (select version from luna_prod.decisiones where tenant_id = '${MORLA}' and version is not null order by creado_en desc limit 1) version_luna,
  (select max(creado_en) from luna_prod.decisiones where tenant_id = '${MORLA}') ultima_decision,
  (select porcentaje from luna_prod.config where tenant_id = '${MORLA}') piloto_pct,
  (select canales from luna_prod.config where tenant_id = '${MORLA}') piloto_canales,
  (select row_to_json(c) from (select modo, envio_real_autorizado, pausa, horas_espera, limite_diario, dias_entre_cliente, hora_inicio, hora_fin,
      consentimiento_auto, solo_plantillas_sistema from luna_privada.config_27 where empresa = '${MORLA}') c) config_27,
  (select row_to_json(c) from (select simulacion, envio_real_solicitudes, captura_real from luna_privada.consentimiento_b1 where empresa = '${MORLA}') c) consentimiento_b1,
  (select count(*) from luna_privada.consentimiento_b1 where envio_real_solicitudes or captura_real) empresas_con_real,
  (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'luna_privada.consentimiento_b1'::regclass and conname = 'consentimiento_b1_sin_real') check_sin_real,
  to_regclass('luna_privada.consentimiento_c') is not null tabla_consentimiento_c,
  (select count(*) from pg_proc where proname in ('luna283c_servicio', 'luna283c_admin', 'luna283c_texto_webhook')) funciones_283c,
  (select exists (select 1 from public.schema_migraciones where archivo like 'luna_seguimiento_283c%')) migracion_283c,
  (select count(*) from luna_privada.b1_solicitudes where modo = 'real') solicitudes_reales,
  (select count(*) from luna_privada.b1_consentimientos where modo = 'real') permisos_reales,
  (select count(*) from luna_privada.b1_consentimientos where modo = 'real' and opcion = 'si' and estado in ('vigente', 'reservado')) permisos_reales_vigentes,
  (select count(*) from luna_privada.consentimientos_27) consentimientos_escritos,
  (select count(*) from luna_privada.intentos_27) intentos_seguimiento,
  (select count(*) from luna_privada.intentos_27 where estado = 'enviado') seguimientos_enviados,
  (select coalesce(jsonb_agg(jobname order by jobname), '[]'::jsonb) from cron.job where jobname like 'luna%') cron_luna,
  (select count(*) from cron.job where jobname like '%283c%') cron_283c,
  (select row_to_json(c) from (select habilitada, max_mensajes from luna_privada.b3_config where empresa = '${MORLA}') c) laboratorio_b3,
  (select coalesce(jsonb_agg(name order by name), '[]'::jsonb) from vault.secrets where name like 'luna%') secretos_luna_nombres;
ROLLBACK;` }) });
  const t = await r.text();
  if (!r.ok) throw new Error(`consulta falló (${r.status}): ${t.slice(0, 300)}`);
  const [x] = JSON.parse(t);
  const f = await api('/functions');
  const lista = f.ok ? await f.json() : [];
  const funciones = Object.fromEntries(lista.filter((y) => ['crm-agente', 'luna-seguimiento', 'zernio-webhook', 'luna-prueba-interna', 'luna-laboratorio']
    .includes(y.slug)).map((y) => [y.slug, { version: y.version, verify_jwt: y.verify_jwt, actualizado: y.updated_at }]));
  return { leido: new Date().toISOString(), modo: 'solo lectura', ...x, funciones };
}

export function verificar(e) {
  const c = [];
  const ok = (nombre, cond, valor) => c.push({ nombre, ok: !!cond, valor });
  // crm-agente v62 = Luna 3.2.3-A (publicación de Codex del 27/12). Si ya hay decisiones posteriores, deben decir 3.2.3-A.
  ok('Luna 3.2.3-A en producción (crm-agente v62)', e.funciones['crm-agente']?.version === 62
     && (/3\.2\.3-A/.test(String(e.version_luna)) || !(Number(e.funciones['crm-agente']?.actualizado) < Date.parse(e.ultima_decision || 0))),
     { crm_agente: e.funciones['crm-agente']?.version, ultima_decision: e.ultima_decision, version_ultima_decision: e.version_luna });
  ok('Piloto al 50 %', Number(e.piloto_pct) === 50, e.piloto_pct);
  ok('Seguimiento automático habilitado por Codex sin cambios', e.config_27?.modo === 'automatico' && e.config_27?.envio_real_autorizado === true
     && e.config_27?.horas_espera === 18 && e.config_27?.limite_diario === 20 && e.config_27?.dias_entre_cliente === 7 && e.config_27?.consentimiento_auto === false, e.config_27);
  ok('Solicitudes y captura reales APAGADAS', e.consentimiento_b1?.envio_real_solicitudes === false && e.consentimiento_b1?.captura_real === false && Number(e.empresas_con_real) === 0, e.consentimiento_b1);
  ok('CHECK «sin real» intacto (283c NO aplicada)', !!e.check_sin_real && !e.tabla_consentimiento_c && Number(e.funciones_283c) === 0 && !e.migracion_283c,
     { check: !!e.check_sin_real, tabla: e.tabla_consentimiento_c, funciones: e.funciones_283c, migracion: e.migracion_283c });
  ok('Cero solicitudes reales', Number(e.solicitudes_reales) === 0, e.solicitudes_reales);
  ok('Cero permisos reales', Number(e.permisos_reales) === 0 && Number(e.permisos_reales_vigentes) === 0, e.permisos_reales);
  ok('Sin cron de la 283c', Number(e.cron_283c) === 0, e.cron_luna);
  ok('Laboratorio B.3 apagado', e.laboratorio_b3?.habilitada === false, e.laboratorio_b3);
  ok('Edge Functions sin publicar (luna-seguimiento v5, zernio-webhook v24)',
     e.funciones['luna-seguimiento']?.version === 5 && e.funciones['zernio-webhook']?.version === 24, e.funciones);
  return c;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('luna283c/estado-produccion.mjs')) {
  const e = await estadoProduccion();
  const c = verificar(e);
  for (const x of c) console.log(`${x.ok ? '✓' : '✗'} ${x.nombre}`);
  if (process.argv.includes('--guardar')) {
    mkdirSync('docs/evidencias/luna283c', { recursive: true });
    writeFileSync('docs/evidencias/luna283c/estado-produccion.json', JSON.stringify({ ...e, verificacion: c }, null, 2) + '\n');
  }
  if (c.some((x) => !x.ok)) process.exit(1);
}
