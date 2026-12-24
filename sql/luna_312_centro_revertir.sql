-- Revertir sql/luna_312_centro.sql: luna31_conocimientos vuelve a la definición 3.1.1 (capturada de la base el 24/12/2026) y se quita el indicador.
begin;
CREATE OR REPLACE FUNCTION public.luna31_conocimientos(p_tipo text DEFAULT NULL::text, p_estado text DEFAULT NULL::text, p_buscar text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'tipo', k.tipo, 'datos', k.datos, 'estado', k.estado, 'version', k.version, 'fuente', k.fuente, 'nota', k.nota, 'motivo', k.motivo,
      'creado_en', k.creado_en, 'aprobado_en', k.aprobado_en, 'revisar_en', k.revisar_en, 'aprobado_por', (select coalesce(p.full_name, p.email) from public.profiles p where p.id = k.aprobado_por),
      'usos', (select count(*) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id),
      'ultimo_uso', (select max(creado_en) from luna_conocimiento.utilizaciones z where z.conocimiento_id = k.id)) order by k.actualizado_en desc)
    from luna_conocimiento.conocimientos k where k.tenant_id = t and (p_tipo is null or k.tipo = p_tipo) and (p_estado is null or k.estado = p_estado)
      and (p_buscar is null or k.datos::text ilike '%' || p_buscar || '%') limit 300), '[]'::jsonb);
end $function$;
drop function if exists public.luna312_indicador();
commit;
SELECT public.registrar_migracion('luna_312_centro_revertir.sql');
