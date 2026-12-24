-- Revertir sql/luna_312_auditoria.sql: la auditoría diaria vuelve a terminar en la sección de privacidad (2.9.2.5).
begin;
do $$
declare d text;
begin
  d := pg_get_functiondef('luna_privada.resumen_2925_html(date)'::regprocedure);
  d := replace(d, ' || coalesce(luna_privada.resumen_312_html(dia), '''');', ';');
  execute d;
end $$;
drop function if exists luna_privada.resumen_312_html(date);
commit;
SELECT public.registrar_migracion('luna_312_auditoria_revertir.sql');
