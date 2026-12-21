-- Revierte sql/luna_lab_2923d.sql y deja el laboratorio como en 2.9.2.3-C (con el arreglo de suplidor_local_id).
-- Exportar antes la evidencia. No borra exámenes ni el libro de costos; solo el libro de avisos simulados.
begin;
do $$
declare d text;
begin
  if exists (select 1 from luna_lab.examenes where estado in ('PENDIENTE','VALIDANDO','PILOTO','EN_EJECUCION') and tipo <> 'privada') then raise exception 'hay exámenes activos: pausar o cancelar primero'; end if;
  d := pg_get_functiondef('public.luna_lab_tomar(text,text,text,integer,integer)'::regprocedure);
  d := replace(d, ',''examen20'',''variantes'') and not exists', ') and not exists');
  d := regexp_replace(d, 'if e\.huella is distinct from p_huella then\s+delete from luna_lab\.avisos[^;]+;', 'if e.huella is distinct from p_huella then');
  execute d;
  d := pg_get_functiondef('public.luna_lab_panel(text,jsonb)'::regprocedure);
  d := replace(d, ',''examen20'',''variantes'')', ')');
  d := replace(d, 'if r->>''tipo'' in (''verificacion'',''piloto'') then v_prev := v_id; end if;', 'v_prev := v_id;');
  execute d;
  d := pg_get_functiondef('public.luna_lab_inventario(uuid,text,jsonb)'::regprocedure);
  d := replace(d, 'jsonb_agg(to_jsonb(g) - ''costo'' - ''margen_pct'')', 'jsonb_agg(to_jsonb(g))');
  d := replace(d, 'q.tenant_id = p_tenant and coalesce(q.activo, true) and q.codigo in', 'q.tenant_id = p_tenant and q.codigo in');
  execute d;
end $$;
drop function if exists public.luna_lab_aviso(uuid,uuid,text,jsonb);
drop table if exists luna_lab.avisos;
-- Los exámenes D quedan guardados; la restricción de tipos no los rechaza porque se valida solo lo nuevo.
alter table luna_lab.examenes drop constraint if exists examenes_tipo_check;
alter table luna_lab.examenes add constraint examenes_tipo_check check (tipo in ('verificacion','piloto','examen100','envio830','morla','memoria','privada')) not valid;
commit;
SELECT public.registrar_migracion('luna_lab_2923d_revertir.sql');
