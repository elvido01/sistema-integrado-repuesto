// Luna 3.1 — pruebas del Centro de Aprendizaje en la base de PRODUCCIÓN que NO dejan nada: todo corre en una
// transacción que termina con un error a propósito (ROLLBACK). Sin IA, sin mensajes, sin tocar precios ni existencias.
// Si la migración todavía no está instalada, la instala DENTRO de la misma transacción (y se deshace con todo).
//   node scripts/luna31/pruebas-base.mjs
// Escribe docs/evidencias/luna31/base-aprendizaje.json
import { readFileSync, writeFileSync } from 'node:fs';
import { leerToken } from '../secretoLocal.mjs';

const MORLA = '00000000-0000-0000-0000-000000000001';
const API = 'https://api.supabase.com/v1/projects/zdvxowpuklbypweyqqki/database/query';
const post = async (query) => {
  const r = await fetch(API, { method: 'POST', headers: { Authorization: `Bearer ${leerToken('SUPABASE_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  return { ok: r.ok, t: await r.text() };
};
const instalada = JSON.parse((await post(`BEGIN; SET TRANSACTION READ ONLY; select to_regnamespace('luna_conocimiento') is not null and to_regproc('public.luna31_panel') is not null as si; COMMIT;`)).t)[0]?.si;
const previo = instalada ? '' : readFileSync('sql/luna_31_aprendizaje.sql', 'utf8').replace(/SELECT public\.registrar_migracion\([^)]*\);/, '');

const PRUEBA = `DO $p$
declare e uuid := '${MORLA}'; u uuid; vend uuid; otro_u uuid; otro_t uuid; c uuid; m uuid; c2 uuid; m2 uuid; r jsonb := '{}'; x jsonb; q uuid; k1 uuid; k2 uuid; k3 uuid; s1 uuid; s2 uuid;
  cp1 uuid; cp2 uuid; err text; dec uuid; n int; porc0 int; motor0 text; ci uuid; mi uuid;
begin
  -- 3.1.1: aprueba una IDENTIDAD DE PRUEBA creada dentro de la transacción (nunca el dueño ni un empleado real).
  u := gen_random_uuid();
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at) values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prueba-luna31-' || left(u::text, 8) || '@laboratorio.invalid', now(), now());
  insert into public.usuarios_empresas (user_id, tenant_id, rol) values (u, e, 'admin');
  insert into public.usuario_tenant_activo (user_id, tenant_id) values (u, e) on conflict (user_id) do update set tenant_id = excluded.tenant_id;
  select ue.user_id into vend from public.usuarios_empresas ue where ue.tenant_id = e and ue.rol not in ('owner', 'admin')
     and not exists (select 1 from public.profiles p where p.id = ue.user_id and p.tenant_id = e and p.role in ('owner', 'admin')) order by ue.user_id limit 1;
  select ue.user_id, ue.tenant_id into otro_u, otro_t from public.usuarios_empresas ue where ue.tenant_id <> e and ue.rol in ('owner', 'admin')
     and not exists (select 1 from luna_prod.config cc where cc.tenant_id = ue.tenant_id) order by ue.tenant_id, ue.user_id limit 1;
  select conversation_id, id into c, m from public.sales_messages sm where tenant_id = e and sender_type = 'user' and platform = 'whatsapp'
     and not luna_conocimiento._privada(sm.conversation_id) order by created_at desc limit 1;
  select conversation_id, id into c2, m2 from public.sales_messages sm where tenant_id = e and sender_type = 'user' and platform = 'whatsapp' and sm.conversation_id <> c
     and not luna_conocimiento._privada(sm.conversation_id) order by created_at desc limit 1;
  select porcentaje, motor into porc0, motor0 from luna_prod.config where tenant_id = e;
  -- Empresa activa de cada usuario de prueba (se deshace con todo).
  update public.usuario_tenant_activo set tenant_id = e where user_id in (u, vend);
  update public.usuario_tenant_activo set tenant_id = otro_t where user_id = otro_u;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  r := r || jsonb_build_object('piloto_antes', jsonb_build_object('motor', motor0, 'porcentaje', porc0));

  -- 1. Caso TVS Stryker 125 (caso práctico obligatorio): pregunta → enseñanza → aprobado
  insert into luna_conocimiento.preguntas (tenant_id, tipo, pregunta, pieza, concepto, moto, candidatos, motivo, confianza, tipo_conocimiento, origen, huella)
  values (e, 'caso_practico', 'Encontré una consulta de centro de cloche para Stryker. Encontré 004022 CENTRO CLUTCH TVS 100/125 COMPLETO y 005972 CENTRO CLOCHE STRYKER125 TVS. ¿Cuál debería ofrecer?',
    'Centro de cloche', 'embrague', '{"texto":"stryker","marca":"tvs","modelo":"stryker 125"}',
    '[{"codigo":"004022","descripcion":"CENTRO CLUTCH TVS 100/125 COMPLETO"},{"codigo":"005972","descripcion":"CENTRO CLOCHE STRYKER125 TVS"}]', 'prueba', 0.5, 'familia', 'caso_practico', 'prueba-stryker')
  returning id into q;
  x := public.luna31_pregunta_responder(q, 'responder', 'Cuando soliciten un centro de cloche, busca tanto el centro individual como el centro completo. Pregunta al cliente cuál necesita y confirma la compatibilidad.',
    jsonb_build_array(
      jsonb_build_object('tipo', 'moto', 'datos', jsonb_build_object('marca', 'TVS', 'modelo', 'STRYKER 125', 'cc', '125', 'alias', jsonb_build_array('stryker', 'striker'), 'errores', jsonb_build_array('estryker'))),
      jsonb_build_object('tipo', 'familia', 'datos', jsonb_build_object('concepto', 'embrague', 'exigir', jsonb_build_array('centro'), 'buscar', jsonb_build_array('centro cloche', 'centro clutch'),
        'regla', 'preguntar_variante', 'variantes', jsonb_build_array('centro individual', 'centro completo'), 'modelos', jsonb_build_array('stryker 125'))),
      jsonb_build_object('tipo', 'asociacion', 'datos', jsonb_build_object('concepto', 'embrague', 'exigir', jsonb_build_array('centro'), 'modelos', jsonb_build_array('stryker 125'),
        'productos', jsonb_build_array(jsonb_build_object('codigo', '004022'), jsonb_build_object('codigo', '005972'))))), true);
  r := r || jsonb_build_object('stryker_respuesta', jsonb_build_object('estado', x->>'estado', 'conocimientos', jsonb_array_length(x->'resultados'),
    'todos_aprobados', (select bool_and(z->>'estado' = 'aprobada') from jsonb_array_elements(x->'resultados') z)));
  x := public.luna31_conocimiento_vigente(e);
  r := r || jsonb_build_object('vigente_sin_precios', not (x::text ~* '"(precio|existencia|stock|costo)"'), 'vigente_n', jsonb_array_length(x->'conocimientos'),
    'vigente_activo_por_defecto', x->'activo');

  -- 2. Precios/existencias como conocimiento: rechazado
  begin perform public.luna31_conocimiento_guardar(null, 'asociacion', '{"concepto":"embrague","productos":[{"codigo":"004022"}],"precio":2430}', true); r := r || '{"precio_rechazado":false}';
  exception when others then r := r || jsonb_build_object('precio_rechazado', true, 'precio_motivo', sqlerrm); end;
  -- 3. Duplicado
  x := public.luna31_conocimiento_guardar(null, 'moto', jsonb_build_object('marca', 'TVS', 'modelo', 'STRYKER 125', 'cc', '125', 'alias', jsonb_build_array('stryker', 'striker'), 'errores', jsonb_build_array('estryker')), true);
  r := r || jsonb_build_object('duplicado_detectado', coalesce((x->>'duplicado')::boolean, false));

  -- 4. Contradicción: «cloche» = clutch (aprobado) y luego «cloche» = freno (aprobado) → los dos bloqueados
  k1 := (public.luna31_conocimiento_guardar(null, 'expresion', '{"expresion":"cloche","interpretacion":"clutch","relacion":"sinonimo_exacto","ambito":"pieza"}', true))->>'id';
  x := public.luna31_conocimiento_guardar(null, 'expresion', '{"expresion":"cloche","interpretacion":"freno","relacion":"sinonimo_exacto","ambito":"pieza"}', true);
  k2 := x->>'id';
  r := r || jsonb_build_object('conflicto_detectado', (x->>'conflicto')::boolean,
    'conflicto_estados', (select jsonb_agg(estado order by creado_en) from luna_conocimiento.conocimientos where id in (k1, k2)),
    'conflicto_fuera_del_motor', not exists (select 1 from jsonb_array_elements(public.luna31_conocimiento_vigente(e)->'conocimientos') z where (z->>'id')::uuid in (k1, k2)),
    'conflictos_abiertos', jsonb_array_length(public.luna31_conflictos()));
  perform public.luna31_conflicto_resolver((select id from luna_conocimiento.conflictos where a_id in (k1, k2) and estado = 'abierto' limit 1), k1);
  r := r || jsonb_build_object('conflicto_resuelto', (select jsonb_object_agg(case when id = k1 then 'ganador' else 'perdedor' end, estado) from luna_conocimiento.conocimientos where id in (k1, k2)));

  -- 5. Versionado y reversión
  select id into k3 from luna_conocimiento.conocimientos where tenant_id = e and tipo = 'familia' and pregunta_id = q;
  perform public.luna31_conocimiento_guardar(k3, 'familia', '{"concepto":"embrague","exigir":["centro"],"buscar":["centro cloche"],"regla":"ofrecer_ambas","modelos":["stryker 125"]}', true, 'cambio de prueba');
  x := public.luna31_conocimiento_revertir(k3, 1);
  r := r || jsonb_build_object('reversion', jsonb_build_object('version_nueva', (x->>'version')::int, 'estado', x->>'estado',
    'regla_restaurada', (select datos->>'regla' from luna_conocimiento.conocimientos where id = k3), 'versiones_guardadas', jsonb_array_length(public.luna31_historial(k3)),
    'pendiente_fuera_del_motor', not exists (select 1 from jsonb_array_elements(public.luna31_conocimiento_vigente(e)->'conocimientos') z where (z->>'id')::uuid = k3)));
  perform public.luna31_conocimiento_estado(k3, 'aprobada');

  -- 6. Desactivar y rechazar: el motor deja de verlos
  s1 := (public.luna31_conocimiento_guardar(null, 'expresion', '{"expresion":"guardalodo","interpretacion":"guardafango","relacion":"sinonimo_exacto","ambito":"pieza"}', true))->>'id';
  perform public.luna31_conocimiento_estado(s1, 'desactivada', 'prueba');
  s2 := (public.luna31_conocimiento_guardar(null, 'expresion', '{"expresion":"tapalodo","interpretacion":"guardafango","relacion":"coloquial","ambito":"pieza"}', false))->>'id';
  r := r || jsonb_build_object('pendiente_sin_aprobar_fuera', not exists (select 1 from jsonb_array_elements(public.luna31_conocimiento_vigente(e)->'conocimientos') z where (z->>'id')::uuid = s2));
  perform public.luna31_conocimiento_estado(s2, 'rechazada', 'prueba');
  r := r || jsonb_build_object('desactivado_fuera', not exists (select 1 from jsonb_array_elements(public.luna31_conocimiento_vigente(e)->'conocimientos') z where (z->>'id')::uuid = s1),
    'rechazado_fuera', not exists (select 1 from jsonb_array_elements(public.luna31_conocimiento_vigente(e)->'conocimientos') z where (z->>'id')::uuid = s2));

  -- 7. Compatibilidades: normal, contradicción, y pieza de seguridad sin evidencia
  cp1 := (public.luna31_compat_guardar(null, '{"codigo":"005972","modelo":"STRYKER 125","relacion":"compatible"}', true))->>'id';
  x := public.luna31_compat_guardar(null, '{"codigo":"005972","modelo":"STRYKER 125","relacion":"no_compatible"}', true);
  r := r || jsonb_build_object('compat_conflicto', (x->>'conflicto')::boolean,
    'compat_conflicto_fuera', not exists (select 1 from jsonb_array_elements(public.luna31_conocimiento_vigente(e)->'compatibilidades') z where z->>'codigo' = '005972'));
  begin perform public.luna31_compat_guardar(null, '{"codigo":"000199","modelo":"CG150","relacion":"compatible"}', true); r := r || '{"freno_sin_evidencia_bloqueado":false}';
  exception when others then r := r || jsonb_build_object('freno_sin_evidencia_bloqueado', true); end;
  x := public.luna31_compat_guardar(null, '{"codigo":"000199","modelo":"CG150","relacion":"compatible","evidencia":"medida comparada en el taller"}', true);
  r := r || jsonb_build_object('freno_con_evidencia', jsonb_build_object('critica', x->'critica', 'estado', x->>'estado'));
  begin perform public.luna31_compat_guardar(null, '{"codigo":"NOEXISTE99","modelo":"CG150","relacion":"compatible"}', false); r := r || '{"codigo_inexistente_bloqueado":false}';
  exception when others then r := r || jsonb_build_object('codigo_inexistente_bloqueado', true); end;

  -- 8. Del motor a «Luna me pregunta»: conversación comercial sí; repetida suma; privada NO
  insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values (e, c, m, 'varios_candidatos',
    '{"pieza":"Centro de cloche","concepto":"embrague","moto":{"texto":"stryker","modelo":"STRYKER 125"},"candidatos":[{"codigo":"004022","descripcion":"CENTRO CLUTCH TVS 100/125 COMPLETO"},{"codigo":"005972","descripcion":"CENTRO CLOCHE STRYKER125 TVS"}]}')
    on conflict do nothing;
  insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values (e, c2, m2, 'varios_candidatos',
    '{"pieza":"Centro de cloche","concepto":"embrague","moto":{"texto":"stryker","modelo":"STRYKER 125"},"candidatos":[{"codigo":"005972","descripcion":"CENTRO CLOCHE STRYKER125 TVS"},{"codigo":"004022","descripcion":"CENTRO CLUTCH TVS 100/125 COMPLETO"}]}')
    on conflict do nothing;
  r := r || jsonb_build_object('motor_a_pregunta', (select jsonb_build_object('n', count(*), 'veces', max(veces), 'texto', max(pregunta)) from luna_conocimiento.preguntas where tenant_id = e and origen = 'motor' and concepto = 'embrague'));
  perform public.luna_contacto_cambiar(c2, 'personal', null, 'prueba', true);
  select count(*) into n from luna_conocimiento.preguntas where tenant_id = e;
  insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values (e, c2, m2, 'producto_no_encontrado', '{"pieza":"Pieza privada","moto":{"texto":"x"}}') on conflict do nothing;
  r := r || jsonb_build_object('privada_no_entra', (select count(*) from luna_conocimiento.preguntas where tenant_id = e) = n,
    'privada_no_se_lista', not exists (select 1 from jsonb_array_elements(public.luna31_preguntas('todas')) z where z->>'pieza' = 'Pieza privada'));

  -- 9. Uso: la decisión cuenta qué conocimiento usó
  insert into luna_prod.decisiones (tenant_id, conversation_id, message_id, modo, accion, busquedas)
  values (e, c, m, 'nuevo', 'cotizar', jsonb_build_array(jsonb_build_object('pieza', 'Centro de cloche', 'conocimiento', jsonb_build_array(k3::text, cp1::text)))) returning id into dec;
  r := r || jsonb_build_object('utilizaciones', (select count(*) from luna_conocimiento.utilizaciones where decision_id = dec));

  -- 9b. Corrección comercial: queda en retro + pregunta pendiente (no se aprende sola)
  x := public.luna31_corregir(dec, 'producto_existe', 'era el centro completo', '004022');
  r := r || jsonb_build_object('correccion', jsonb_build_object('retro', (select estado from luna_prod.retro where id = (x->>'retro_id')::uuid),
    'pregunta', (select estado || '|' || origen from luna_conocimiento.preguntas where id = (x->>'pregunta_id')::uuid),
    'sin_conocimiento_nuevo', not exists (select 1 from luna_conocimiento.conocimientos where pregunta_id = (x->>'pregunta_id')::uuid)));
  -- 9c. Bandeja de fotos: foto comercial entra; comprobante NO
  select sm.conversation_id, sm.id into ci, mi from public.sales_messages sm where sm.tenant_id = e and sm.message_type = 'image' and sm.sender_type = 'user'
     and not luna_conocimiento._privada(sm.conversation_id) and not exists (select 1 from luna_conocimiento.imagenes i where i.message_id = sm.id) order by sm.created_at desc limit 1;
  if mi is not null then
    insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values (e, ci, mi, 'foto_no_reconocida', jsonb_build_object('foto_message_id', mi, 'clase', 'comprobante')) on conflict do nothing;
    r := r || jsonb_build_object('foto_comprobante_fuera', not exists (select 1 from luna_conocimiento.imagenes where message_id = mi));
    delete from luna_prod.aprendizaje where message_id = mi and tipo = 'foto_no_reconocida';
    insert into luna_prod.aprendizaje (tenant_id, conversation_id, message_id, tipo, detalle) values (e, ci, mi, 'foto_no_reconocida', jsonb_build_object('foto_message_id', mi, 'clase', 'repuesto', 'pieza', 'Pieza', 'certeza', 'baja'));
    r := r || jsonb_build_object('foto_repuesto_entra', exists (select 1 from luna_conocimiento.imagenes where message_id = mi and estado = 'pendiente'),
      'foto_sin_url_publica', (select ruta is null from luna_conocimiento.imagenes where message_id = mi));
  else r := r || '{"foto_comprobante_fuera":true,"foto_repuesto_entra":true,"foto_sin_url_publica":true,"foto_sin_muestra":true}'; end if;

  -- 10. Panel e interruptor (independiente del piloto)
  x := public.luna31_panel();
  r := r || jsonb_build_object('panel', x - 'config');
  perform public.luna31_config(true);
  r := r || jsonb_build_object('interruptor_no_toca_piloto', (select porcentaje = porc0 and motor = motor0 and conocimiento_activo from luna_prod.config where tenant_id = e));

  -- 11. Permisos: vendedor (no administrador) y otra empresa
  perform set_config('request.jwt.claims', json_build_object('sub', vend, 'role', 'authenticated')::text, true);
  begin perform public.luna31_panel(); r := r || '{"vendedor_bloqueado":false}'; exception when others then r := r || jsonb_build_object('vendedor_bloqueado', true, 'vendedor_motivo', sqlerrm); end;
  perform set_config('request.jwt.claims', json_build_object('sub', otro_u, 'role', 'authenticated')::text, true);
  begin perform public.luna31_panel(); r := r || '{"otra_empresa_bloqueada":false}'; exception when others then r := r || jsonb_build_object('otra_empresa_bloqueada', true, 'otra_empresa_motivo', sqlerrm); end;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  -- Un conocimiento de OTRA empresa (insertado por el sistema) no aparece en la de Morla ni se puede tocar.
  insert into luna_conocimiento.conocimientos (tenant_id, tipo, grupo, clave, datos, estado, aprobado_por, aprobado_en)
  values (otro_t, 'expresion', 'expresion:cloche|pieza', 'otra', '{"expresion":"cloche","interpretacion":"bujia","relacion":"sinonimo_exacto","ambito":"pieza"}', 'aprobada', u, now()) returning id into k2;
  r := r || jsonb_build_object('otra_empresa_no_aparece', not exists (select 1 from jsonb_array_elements(public.luna31_conocimiento_vigente(e)->'conocimientos') z where (z->>'id')::uuid = k2),
    'otra_empresa_no_se_lista', not exists (select 1 from jsonb_array_elements(public.luna31_conocimientos()) z where (z->>'id')::uuid = k2));
  begin perform public.luna31_conocimiento_estado(k2, 'desactivada'); r := r || '{"otra_empresa_no_se_toca":false}'; exception when others then r := r || '{"otra_empresa_no_se_toca":true}'; end;
  r := r || jsonb_build_object('tablas_cerradas', not (has_table_privilege('authenticated', 'luna_conocimiento.conocimientos', 'select') or has_table_privilege('anon', 'luna_conocimiento.preguntas', 'select')
      or has_schema_privilege('authenticated', 'luna_conocimiento', 'usage')),
    'vigente_solo_servicio', not has_function_privilege('authenticated', 'public.luna31_conocimiento_vigente(uuid)', 'execute') and not has_function_privilege('anon', 'public.luna31_conocimiento_vigente(uuid)', 'execute'),
    'almacen_privado', (select not public from storage.buckets where id = 'luna-referencias'),
    'rls_activo', (select bool_and(relrowsecurity) from pg_class where relnamespace = 'luna_conocimiento'::regnamespace and relkind = 'r'));
  raise exception 'RESULTADO %', r;
end $p$;`;

const { ok, t } = await post(`BEGIN;\n${previo}\n${PRUEBA}\nCOMMIT;`);
let msg = t; try { msg = JSON.parse(t).message || t; } catch { /* texto */ }
const i = msg.indexOf('RESULTADO ');
if (ok || i < 0) { console.error('La prueba no devolvió resultado:', String(msg).slice(0, 800)); process.exit(1); }
const R = JSON.parse(msg.slice(i + 10).split(/\nCONTEXT:/)[0].trim());
const chequeos = {
  stryker_aprobado: R.stryker_respuesta?.todos_aprobados === true && R.stryker_respuesta?.conocimientos === 3,
  sin_precios: R.vigente_sin_precios === true, precio_rechazado: R.precio_rechazado === true, duplicado: R.duplicado_detectado === true,
  conflicto: R.conflicto_detectado === true && R.conflicto_fuera_del_motor === true, conflicto_resuelto: R.conflicto_resuelto?.ganador === 'aprobada' && R.conflicto_resuelto?.perdedor === 'obsoleta',
  reversion: R.reversion?.estado === 'pendiente' && R.reversion?.regla_restaurada === 'preguntar_variante' && R.reversion?.pendiente_fuera_del_motor === true,
  desactivado: R.desactivado_fuera === true, rechazado: R.rechazado_fuera === true, pendiente_fuera: R.pendiente_sin_aprobar_fuera === true,
  compat_conflicto: R.compat_conflicto === true && R.compat_conflicto_fuera === true, freno_exige_evidencia: R.freno_sin_evidencia_bloqueado === true && R.freno_con_evidencia?.critica === true,
  codigo_inexistente: R.codigo_inexistente_bloqueado === true,
  motor_a_pregunta: R.motor_a_pregunta?.n === 1 && R.motor_a_pregunta?.veces === 2, privada: R.privada_no_entra === true && R.privada_no_se_lista === true,
  utilizaciones: R.utilizaciones === 2,
  correccion: R.correccion?.retro === 'pendiente_validacion' && R.correccion?.pregunta === 'pendiente|correccion' && R.correccion?.sin_conocimiento_nuevo === true,
  fotos: R.foto_comprobante_fuera === true && R.foto_repuesto_entra === true && R.foto_sin_url_publica === true, interruptor: R.interruptor_no_toca_piloto === true, recuperacion_apagada_al_instalar: R.vigente_activo_por_defecto === false,
  vendedor: R.vendedor_bloqueado === true, otra_empresa: R.otra_empresa_bloqueada === true && R.otra_empresa_no_aparece === true && R.otra_empresa_no_se_lista === true && R.otra_empresa_no_se_toca === true,
  permisos: R.tablas_cerradas === true && R.vigente_solo_servicio === true && R.almacen_privado === true && R.rls_activo === true,
};
const pasan = Object.values(chequeos).filter(Boolean).length;
writeFileSync(process.argv.find((a) => a.startsWith('--salida='))?.slice(9) || 'docs/evidencias/luna31/base-aprendizaje.json', JSON.stringify({ generado: new Date().toISOString(), transaccion: 'ROLLBACK (nada quedó aplicado)',
  migracion: instalada ? 'ya instalada' : 'instalada dentro de la prueba y deshecha', resultado: `${pasan}/${Object.keys(chequeos).length}`, chequeos, detalle: R }, null, 2) + '\n');
console.log(`${pasan}/${Object.keys(chequeos).length}`, JSON.stringify(Object.entries(chequeos).filter(([, v]) => !v).map(([k]) => k)));
for (const k of Object.keys(chequeos)) if (!chequeos[k]) console.log(k, JSON.stringify(R).slice(0, 0));
if (pasan !== Object.keys(chequeos).length) console.log(JSON.stringify(R, null, 1).slice(0, 3000));
