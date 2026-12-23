// Luna 2.9.2.5 — pruebas en la base de PRODUCCIÓN que NO dejan nada: cada bloque corre en una transacción que
// termina con un error a propósito (ROLLBACK). Sin IA, sin mensajes. Escribe en docs/evidencias/luna2925/:
// proteccion-contactos.json, seguridad.json, aislamiento.json, reversion.json.
//   node scripts/luna2925/pruebas-base.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const DIR = 'docs/evidencias/luna2925/';
const MORLA = '00000000-0000-0000-0000-000000000001';
async function sinDejarNada(query) {
  const r = await fetch('https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query', { method: 'POST',
    headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `BEGIN;\n${query}\n;COMMIT;` }) });
  const t = await r.text();
  let msg = t; try { msg = JSON.parse(t).message || t; } catch { /* texto plano */ }
  const i = msg.indexOf('RESULTADO ');
  if (r.ok || i < 0) throw new Error('la prueba no devolvió resultado (¿se aplicó algo?): ' + String(msg).slice(0, 400));
  const cuerpo = msg.slice(i + 10).split(/\nCONTEXT:/)[0].trim();
  return JSON.parse(cuerpo);
}
const ok = (c) => (c ? 'PASS' : 'FAIL');
const guardar = (f, o) => writeFileSync(DIR + f, JSON.stringify({ generado: new Date().toISOString(), transaccion: 'ROLLBACK (nada quedó aplicado)', ...o }, null, 2) + '\n');

// ── Protección de contactos + aislamiento (como dueño/administrador de Morla, simulado) ──
const P = await sinDejarNada(`DO $p$
declare e uuid := '${MORLA}'; c uuid; m uuid; u uuid; otro uuid; r jsonb := '{}'; n0 int; x text;
begin
  select conversation_id, id into c, m from public.sales_messages where tenant_id = e and sender_type = 'user' and platform = 'whatsapp' order by created_at desc limit 1;
  select ue.user_id into u from public.usuarios_empresas ue where ue.tenant_id = e and ue.rol in ('owner', 'admin') order by (ue.rol = 'owner') desc, ue.user_id limit 1;
  select id into otro from public.sales_conversations where tenant_id <> e order by last_user_message_at desc nulls last limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  select count(*) into n0 from luna_prod.contacto_modo_historial;
  -- Piloto leído ANTES de la reversión simulada (que se deshace con todo lo demás).
  r := r || jsonb_build_object('piloto_real', (select jsonb_build_object('motor', motor, 'porcentaje', porcentaje) from luna_prod.config where tenant_id = e));
  perform public.luna_contacto_cambiar(c, 'personal', null, 'prueba', true);
  r := r || jsonb_build_object('personal_excluida', public._ia_conversacion_excluida(c), 'personal_previo', public.luna_contexto_previo(c, m) - 'historial',
    'personal_sin_historial', not (public.luna_contexto_previo(c, m) ? 'historial'));
  perform public.luna_contacto_cambiar(c, 'solo_humano', null, null, true);
  r := r || jsonb_build_object('solo_humano_puede', public.crm_agente_puede(c, m)::jsonb->>'motivo', 'solo_humano_excluida', public._ia_conversacion_excluida(c));
  perform public.luna_contacto_cambiar(c, 'observacion', null, null, true);
  r := r || jsonb_build_object('observacion_puede', public.crm_agente_puede(c, m)::jsonb->>'motivo');
  perform public.luna_contacto_cambiar(c, 'suplidor', null, null, true);
  r := r || jsonb_build_object('suplidor_puede', public.crm_agente_puede(c, m)::jsonb->>'motivo');
  perform public.luna_contacto_cambiar(c, 'pausa', 1, null, true);
  r := r || jsonb_build_object('pausa_puede', public.crm_agente_puede(c, m)::jsonb->>'motivo');
  update luna_prod.contacto_modo set cambiado_en = now() - interval '3 hours', pausa_hasta = now() - interval '1 minute' where tenant_id = e and modo = 'pausa';
  r := r || jsonb_build_object('pausa_vencida_modo', coalesce(public._ia_contacto_modo_manual(c), 'automatico'));
  perform public.luna_contacto_cambiar(c, 'personal', null, null, true);
  -- La reversión del MOTOR no toca las protecciones.
  perform public.luna_prod_revertir(e, 'prueba 2.9.2.5 (se deshace)', false, null, null);
  r := r || jsonb_build_object('tras_revertir_motor', (select motor from luna_prod.config where tenant_id = e), 'tras_revertir_sigue_protegido', public._ia_conversacion_excluida(c));
  perform public.luna_contacto_cambiar(c, 'automatico', null, null, true);
  r := r || jsonb_build_object('reactivado_modo', coalesce(public._ia_contacto_modo_manual(c), 'automatico'), 'filas_modo', (select count(*) from luna_prod.contacto_modo where tenant_id = e),
    'historial_nuevo', (select count(*) from luna_prod.contacto_modo_historial) - n0);
  -- Otra empresa: no se puede ver ni cambiar.
  begin perform public.luna_contacto_estado(otro); r := r || '{"otra_empresa_estado":"VISIBLE"}'; exception when others then r := r || jsonb_build_object('otra_empresa_estado', sqlerrm); end;
  begin perform public.luna_contacto_cambiar(otro, 'personal', null, null, true); r := r || '{"otra_empresa_cambiar":"CAMBIADO"}'; exception when others then r := r || jsonb_build_object('otra_empresa_cambiar', sqlerrm); end;
  -- Registro sin texto: un campo «texto» no entra; señales con espacios tampoco.
  perform public.luna_contexto_registrar(c, m, '{"categoria":"PERSONAL","decision":"silencio","senales":["salud","texto privado con espacios"],"texto":"NO DEBE GUARDARSE"}');
  r := r || jsonb_build_object('registro_columnas', (select jsonb_agg(column_name order by ordinal_position) from information_schema.columns where table_schema = 'luna_prod' and table_name = 'contexto'),
    'registro_senales', (select senales from luna_prod.contexto where message_id = m));
  r := r || jsonb_build_object('aislamiento', jsonb_build_object(
    'contexto_activo_otras_empresas', (select count(*) from luna_prod.config where contexto_activo and tenant_id <> e),
    'contexto_activo_morla', (select contexto_activo from luna_prod.config where tenant_id = e),
    'modos_otras_empresas', (select count(*) from luna_prod.contacto_modo where tenant_id <> e),
    'piloto', r->'piloto_real'));
  raise exception 'RESULTADO %', r;
end $p$;`);

const proteccion = [
  ['personal → conversación privada (memoria, avisos, encargos, fuera de horario, 2.7)', P.personal_excluida === true],
  ['personal → crm-agente no recibe ni un texto (sin historial)', P.personal_sin_historial === true && P.personal_previo?.protegido === true],
  ['solo atención humana frena el envío', /atención humana/.test(P.solo_humano_puede || '')],
  ['observación frena el envío', /observación/.test(P.observacion_puede || '')],
  ['suplidor frena el envío', /suplidor/.test(P.suplidor_puede || '')],
  ['pausa frena el envío', /pausada/.test(P.pausa_puede || '')],
  ['una pausa vencida ya no frena', P.pausa_vencida_modo === 'automatico'],
  ['regresar al motor anterior NO quita la protección', P.tras_revertir_motor === 'anterior' && P.tras_revertir_sigue_protegido === true],
  ['reactivar quita el modo y queda en el historial', P.reactivado_modo === 'automatico' && P.historial_nuevo >= 7],
].map(([n, c]) => ({ prueba: n, resultado: ok(c) }));
guardar('proteccion-contactos.json', { pruebas: proteccion, detalle: P });

// ── Permisos (privilegios reales en la base) ──
const S = await sinDejarNada(`DO $s$
declare r jsonb := '{}'; f text; roles text[] := array['anon', 'authenticated', 'service_role'];
  funcs text[] := array['public.luna_contacto_estado(uuid)', 'public.luna_contacto_cambiar(uuid,text,integer,text,boolean)', 'public.luna_retro_registrar(uuid,text,uuid,text)',
    'public.luna_privacidad_panel(text,integer)', 'public.luna_contexto_previo(uuid,uuid)', 'public.luna_contexto_registrar(uuid,uuid,jsonb)',
    'public._luna_contacto_estado(uuid)', 'public._ia_contacto_modo_manual(uuid)', 'public._ia_contacto_claves(uuid)', 'public._luna_es_miembro()'];
  t text; ro text;
begin
  foreach f in array funcs loop
    r := r || jsonb_build_object(f, (select jsonb_object_agg(ro2, has_function_privilege(ro2, f, 'execute')) from unnest(roles) ro2));
  end loop;
  foreach t in array array['contacto_modo', 'contacto_modo_historial', 'contexto', 'retro'] loop
    r := r || jsonb_build_object('luna_prod.' || t, jsonb_build_object('rls', (select relrowsecurity from pg_class where oid = ('luna_prod.' || t)::regclass),
      'anon_select', has_table_privilege('anon', 'luna_prod.' || t, 'select'), 'authenticated_select', has_table_privilege('authenticated', 'luna_prod.' || t, 'select')));
  end loop;
  r := r || jsonb_build_object('schema_luna_prod_anon', has_schema_privilege('anon', 'luna_prod', 'usage'), 'schema_luna_prod_authenticated', has_schema_privilege('authenticated', 'luna_prod', 'usage'));
  r := r || jsonb_build_object('versiones', (select jsonb_object_agg(proname, n) from (select proname, count(*) n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and proname in ('crm_agente_puede', '_ia_conversacion_excluida', 'hermes_sombra_pendientes', 'crm_clasificar_pendientes', 'luna_retro_registrar', 'luna_contacto_cambiar') group by proname) x));
  r := r || jsonb_build_object('stable_que_escriben', (select coalesce(jsonb_agg(proname), '[]') from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and proname in ('luna_contexto_previo', 'luna_contacto_estado', 'luna_privacidad_panel', '_luna_contacto_estado') and provolatile = 's'
      and pg_get_functiondef(p.oid) ~* '\\m(insert|update|delete)\\M'));
  raise exception 'RESULTADO %', r;
end $s$;`);
const panelFns = ['public.luna_contacto_estado(uuid)', 'public.luna_contacto_cambiar(uuid,text,integer,text,boolean)', 'public.luna_retro_registrar(uuid,text,uuid,text)', 'public.luna_privacidad_panel(text,integer)'];
const motorFns = ['public.luna_contexto_previo(uuid,uuid)', 'public.luna_contexto_registrar(uuid,uuid,jsonb)'];
const internas = ['public._luna_contacto_estado(uuid)', 'public._ia_contacto_modo_manual(uuid)', 'public._ia_contacto_claves(uuid)', 'public._luna_es_miembro()'];
const seguridad = [
  ['anon no ejecuta ninguna función nueva', [...panelFns, ...motorFns, ...internas].every((f) => S[f]?.anon === false)],
  ['funciones de pantalla: solo usuarios con sesión (y la base exige empresa/rol)', panelFns.every((f) => S[f]?.authenticated === true)],
  ['funciones del motor: solo service_role', motorFns.every((f) => S[f]?.authenticated === false && S[f]?.service_role === true)],
  ['funciones internas: nadie de fuera', internas.every((f) => S[f]?.authenticated === false)],
  ['tablas con RLS y sin acceso directo', ['contacto_modo', 'contacto_modo_historial', 'contexto', 'retro'].every((t) => S['luna_prod.' + t]?.rls && !S['luna_prod.' + t]?.anon_select && !S['luna_prod.' + t]?.authenticated_select)],
  ['esquema luna_prod cerrado a anon y authenticated', S.schema_luna_prod_anon === false && S.schema_luna_prod_authenticated === false],
  ['una sola versión de cada función cambiada', Object.values(S.versiones || {}).every((n) => n === 1)],
  ['ninguna función STABLE nueva escribe', (S.stable_que_escriben || []).length === 0],
  ['otra empresa: no se ve el estado', /otra empresa|permiso/i.test(P.otra_empresa_estado || '')],
  ['otra empresa: no se cambia el modo', /otra empresa|permiso/i.test(P.otra_empresa_cambiar || '')],
  ['el registro de contexto no tiene columna de texto', !(P.registro_columnas || []).some((c) => /texto|mensaje|message_text/.test(c))],
  ['señales con texto libre no se guardan', JSON.stringify(P.registro_senales) === '["salud"]'],
].map(([n, c]) => ({ prueba: n, resultado: ok(c) }));
guardar('seguridad.json', { pruebas: seguridad, privilegios: S });
guardar('aislamiento.json', { pruebas: [
  ['la capa de contexto solo está encendida en Morla', P.aislamiento?.contexto_activo_otras_empresas === 0 && P.aislamiento?.contexto_activo_morla === true],
  ['ninguna otra empresa tiene modos guardados (nada se tocó)', P.aislamiento?.modos_otras_empresas === 0],
  ['piloto de Morla sigue controlado al 10 %', P.aislamiento?.piloto?.motor === 'controlado' && P.aislamiento?.piloto?.porcentaje === 10],
].map(([n, c]) => ({ prueba: n, resultado: ok(c) })), detalle: P.aislamiento });

// ── Reversión de la migración: se aplica de verdad dentro de la transacción y se deshace ──
const rev = readFileSync('sql/luna_2925_privacidad_revertir.sql', 'utf8').replace(/SELECT public\.registrar_migracion\([^)]*\);/, '');
const R = await sinDejarNada(`${rev}
DO $r$ declare r jsonb; begin
  r := jsonb_build_object(
    'funciones_nuevas_quedan', (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'
      and proname in ('luna_contacto_estado', 'luna_contacto_cambiar', 'luna_privacidad_panel', 'luna_contexto_previo', 'luna_contexto_registrar', '_ia_contacto_modo_manual')),
    'puede_sin_modos', (select pg_get_functiondef('public.crm_agente_puede(uuid,uuid,uuid)'::regprocedure) !~ 'modo_contacto'),
    'excluida_sin_modos', (select pg_get_functiondef('public._ia_conversacion_excluida(uuid)'::regprocedure) !~ '_ia_contacto_modo_manual'),
    'tablas_conservadas', (select count(*) from information_schema.tables where table_schema = 'luna_prod' and table_name in ('contacto_modo', 'contacto_modo_historial', 'contexto', 'retro')),
    'contexto_activo', (select contexto_activo from luna_prod.config where tenant_id = '${MORLA}'));
  raise exception 'RESULTADO %', r;
end $r$;`);
guardar('reversion.json', {
  procedimiento: [
    'Motor: botón «REGRESAR AL MOTOR ANTERIOR» (Administrador de IA) o luna_prod_revertir(): vuelve todo al motor anterior; las protecciones de contactos se conservan.',
    'Capa 2.9.2.5: node scripts/correr-sql.mjs sql/luna_2925_privacidad_revertir.sql — restaura las 5 funciones como estaban, apaga la capa, quita las funciones nuevas y CONSERVA las tablas.',
    'Funciones: volver a desplegar crm-agente, zernio-webhook y hermes-sugerir desde el commit anterior (c3f9e0168) con node scripts/desplegar-funcion.mjs <nombre>.',
  ],
  pruebas: [
    ['revertir la migración quita las funciones nuevas', R.funciones_nuevas_quedan === 0],
    ['crm_agente_puede vuelve a su versión anterior', R.puede_sin_modos === true],
    ['_ia_conversacion_excluida vuelve a su versión anterior', R.excluida_sin_modos === true],
    ['las tablas (modos, historial, registro) se conservan', R.tablas_conservadas === 4],
    ['la capa de contexto queda apagada', R.contexto_activo === false],
    ['revertir el MOTOR no quita protecciones (ver proteccion-contactos.json)', P.tras_revertir_sigue_protegido === true],
  ].map(([n, c]) => ({ prueba: n, resultado: ok(c) })), detalle: R });

const todas = [...proteccion, ...seguridad];
console.log(JSON.stringify({ PASS: todas.filter((x) => x.resultado === 'PASS').length, FAIL: todas.filter((x) => x.resultado === 'FAIL').map((x) => x.prueba) }));
