-- (24/12/2026) Luna 3.1.2 §19 — Centro de Aprendizaje y Administrador de IA. SOLO LECTURA: ninguna función de aquí escribe.
-- 1) luna31_conocimientos: por cada conocimiento suma recuperaciones (aplicado + sombra), usos efectivos (acabó en cotización),
--    productos encontrados con él, rechazos (respuesta corregida por un administrador), versiones y un riesgo calculado.
-- 2) luna312_indicador(): tarjeta «CONOCIMIENTO COMERCIAL DE LUNA» del Administrador de IA: modo, % del piloto, reales
--    aprobados disponibles, vigentes, última actualización, usos de hoy (hora RD), preguntas pendientes, riesgos y
--    los sintéticos aparte (aprobados sin persona que los apruebe; en producción deben ser 0:
--    los de prueba viven solo en la memoria del laboratorio y la tabla no admite otra fuente que administrador/vendedor/luna/caso_practico).
-- Reversión: sql/luna_312_centro_revertir.sql (vuelve a la definición 3.1.1 de luna31_conocimientos y quita el indicador).
begin;
create or replace function public.luna31_conocimientos(p_tipo text default null, p_estado text default null, p_buscar text default null)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(x.j order by x.actualizado_en desc) from (
    select k.actualizado_en, jsonb_build_object('id', k.id, 'tipo', k.tipo, 'datos', k.datos, 'estado', k.estado, 'version', k.version, 'fuente', k.fuente, 'nota', k.nota, 'motivo', k.motivo,
      'creado_en', k.creado_en, 'aprobado_en', k.aprobado_en, 'revisar_en', k.revisar_en, 'aprobado_por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = k.aprobado_por),
      'usos', s.usos, 'ultimo_uso', s.ultimo_uso, 'recuperaciones', s.recuperaciones, 'usos_efectivos', s.efectivos, 'usos_sombra', s.sombra,
      'productos_encontrados', s.productos, 'rechazos', s.rechazos, 'versiones', s.versiones,
      'riesgo', case when k.estado = 'en_conflicto' or luna_conocimiento._con_conflicto(t, k.id) or s.rechazos > 0 then 'alto'
                     when k.estado = 'aprobada' and (k.revisar_en < now() or (k.caduca_en is not null and k.caduca_en < now() + interval '15 days')) then 'medio'
                     when k.estado = 'aprobada' and s.usos = 0 then 'sin_uso' else 'bajo' end) j
    from luna_conocimiento.conocimientos k
    cross join lateral (select
        (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id and z.uso = 'aplicado') usos,
        (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id and z.uso = 'sombra') sombra,
        (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id) recuperaciones,
        (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id and z.uso = 'aplicado' and z.accion in ('cotizar', 'cotizar_parcial')) efectivos,
        (select max(creado_en) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id) ultimo_uso,
        (select count(distinct b->>'codigo') from luna_conocimiento.utilizaciones z join luna_prod.decisiones d on d.id = z.decision_id and d.tenant_id = t,
            jsonb_array_elements(coalesce(d.busquedas, '[]'::jsonb)) b
          where z.conocimiento_id = k.id and coalesce(b->>'codigo', '') <> '' and jsonb_typeof(b->'conocimiento') = 'array' and (b->'conocimiento')::text like '%' || k.id::text || '%') productos,
        (select count(distinct r.id) from luna_conocimiento.utilizaciones z join luna_prod.retro r on r.decision_id = z.decision_id and r.tenant_id = t where z.conocimiento_id = k.id and z.uso = 'aplicado') rechazos,
        (select count(*) from luna_conocimiento.versiones v where v.conocimiento_id = k.id) versiones) s
    where k.tenant_id = t and (p_tipo is null or k.tipo = p_tipo) and (p_estado is null or k.estado = p_estado)
      and (p_buscar is null or k.datos::text ilike '%' || p_buscar || '%')
    order by k.actualizado_en desc limit 300) x), '[]'::jsonb);
end $function$;

create or replace function public.luna312_indicador()
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare t uuid := public.get_user_tenant(); u uuid := auth.uid(); c record; hoy timestamptz := (date_trunc('day', now() at time zone 'America/Santo_Domingo')) at time zone 'America/Santo_Domingo';
begin
  if u is null or t is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not (exists (select 1 from public.profiles where id = u and tenant_id = t and role in ('owner', 'admin'))
       or exists (select 1 from public.usuarios_empresas where user_id = u and tenant_id = t and rol in ('owner', 'admin'))) then
    raise exception 'Solo el dueño o un administrador' using errcode = '42501';
  end if;
  select * into c from luna_prod.config where tenant_id = t;
  if not found then return jsonb_build_object('habilitado', false); end if;
  return jsonb_build_object('habilitado', true,
    'modo', coalesce(c.conocimiento_modo, case when c.conocimiento_activo then 'activo_en_piloto' else 'desactivado' end),
    'aplica_en_produccion', coalesce(c.conocimiento_modo, '') = 'activo_en_piloto',
    'motor', c.motor, 'piloto_pct', c.porcentaje,
    'reales_aprobados', luna_conocimiento._reales_aprobados(t),
    'vigentes', (select jsonb_array_length(v->'conocimientos') + jsonb_array_length(v->'compatibilidades') from (select luna_conocimiento._vigente(t) v) z),
    'sinteticos_en_produccion', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado = 'aprobada' and aprobado_por is null)
       + (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'aprobada' and responsable is null),
    'ultima_actualizacion', greatest((select max(actualizado_en) from luna_conocimiento.conocimientos where tenant_id = t), (select max(actualizado_en) from luna_conocimiento.compatibilidades where tenant_id = t)),
    'usos_hoy', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'aplicado' and creado_en >= hoy),
    'sombra_hoy', (select count(*) from luna_conocimiento.utilizaciones where tenant_id = t and uso = 'sombra' and creado_en >= hoy),
    'preguntas_pendientes', (select count(*) from luna_conocimiento.preguntas where tenant_id = t and estado in ('pendiente', 'en_revision', 'mas_informacion')),
    'riesgos', jsonb_build_object(
      'conflictos', (select count(*) from luna_conocimiento.conflictos where tenant_id = t and estado = 'abierto'),
      'con_rechazos', (select count(distinct z.conocimiento_id) from luna_conocimiento.utilizaciones z join luna_prod.retro r on r.decision_id = z.decision_id and r.tenant_id = t where z.tenant_id = t and z.uso = 'aplicado'),
      'revision_vencida', (select count(*) from luna_conocimiento.conocimientos where tenant_id = t and estado = 'aprobada' and revisar_en < now()),
      'seguridad_sin_evidencia', (select count(*) from luna_conocimiento.compatibilidades where tenant_id = t and estado = 'aprobada' and critica and coalesce(evidencia, '') = '')));
end $function$;
revoke all on function public.luna312_indicador() from public, anon;
grant execute on function public.luna312_indicador() to authenticated;
commit;
SELECT public.registrar_migracion('luna_312_centro.sql');
