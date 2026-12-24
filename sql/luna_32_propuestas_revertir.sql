-- Revertir sql/luna_32_propuestas.sql: quita la función. Las propuestas ya registradas (tipo vendedor, huella «v32:…»)
-- quedan como preguntas pendientes; para quitarlas también: delete from luna_conocimiento.preguntas where huella like 'v32:%' and estado = 'pendiente';
begin;
drop function if exists public.luna32_propuesta_vendedor(uuid, jsonb);
commit;
SELECT public.registrar_migracion('luna_32_propuestas_revertir.sql');
