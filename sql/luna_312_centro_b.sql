-- (24/12/2026) Luna 3.1.2 §19 — «Ejemplos» de un conocimiento en el Centro: sus últimos 8 usos (fecha, modo, decisión,
-- productos cotizados). SOLO LECTURA. Sin texto del cliente ni teléfono (privacidad). Reversión: sql/luna_312_centro_b_revertir.sql
begin;
create or replace function public.luna312_ejemplos(p_id uuid)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare t uuid := luna_conocimiento._admin();
begin
  return coalesce((select jsonb_agg(x order by x.creado_en desc) from (
    select z.creado_en, z.uso, z.modo, z.accion,
      (select jsonb_agg(distinct b->>'codigo') from luna_prod.decisiones d, jsonb_array_elements(coalesce(d.busquedas, '[]'::jsonb)) b
        where d.id = z.decision_id and d.tenant_id = t and coalesce(b->>'codigo', '') <> '') codigos,
      exists (select 1 from luna_prod.retro r where r.decision_id = z.decision_id and r.tenant_id = t) corregida
    from luna_conocimiento.utilizaciones z where z.tenant_id = t and z.conocimiento_id = p_id order by z.creado_en desc limit 8) x), '[]'::jsonb);
end $function$;
revoke all on function public.luna312_ejemplos(uuid) from public, anon;
grant execute on function public.luna312_ejemplos(uuid) to authenticated;
commit;
SELECT public.registrar_migracion('luna_312_centro_b.sql');
