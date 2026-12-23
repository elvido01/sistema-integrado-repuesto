-- Revertir Luna 3.1 (Centro de Aprendizaje).
-- 1) La recuperación de conocimiento se apaga (el motor vuelve a responder sin conocimiento aprobado, como en 2.9.2.5-B).
-- 2) Se quitan los disparadores, el proceso horario y las funciones del Centro.
-- 3) LOS DATOS SE CONSERVAN (esquema luna_conocimiento y almacén luna-referencias) para no perder lo que
--    enseñaron las personas. Para borrarlos de verdad, descomentar el bloque final (irreversible).
update luna_prod.config set conocimiento_activo = false, motivo = 'revertido 3.1', actualizado_en = now() where conocimiento_activo;

select cron.unschedule(jobid) from cron.job where jobname = 'luna31-aprender-vendedores';
drop trigger if exists aprendizaje_a_preguntas on luna_prod.aprendizaje;
drop trigger if exists decisiones_conocimiento on luna_prod.decisiones;

drop function if exists public.luna31_conocimiento_vigente(uuid);
drop function if exists public.luna31_detectar_vendedores(int);
drop function if exists public.luna31_panel();
drop function if exists public.luna31_preguntas(text, text, int);
drop function if exists public.luna31_conocimiento_guardar(uuid, text, jsonb, boolean, text, uuid, text);
drop function if exists public.luna31_conocimiento_estado(uuid, text, text);
drop function if exists public.luna31_conocimiento_revertir(uuid, int);
drop function if exists public.luna31_conocimientos(text, text, text);
drop function if exists public.luna31_historial(uuid);
drop function if exists public.luna31_pregunta_responder(uuid, text, text, jsonb, boolean);
drop function if exists public.luna31_compat_guardar(uuid, jsonb, boolean, uuid);
drop function if exists public.luna31_compat_estado(uuid, text);
drop function if exists public.luna31_compatibilidades(text);
drop function if exists public.luna31_conflictos();
drop function if exists public.luna31_conflicto_resolver(uuid, uuid);
drop function if exists public.luna31_imagenes(text);
drop function if exists public.luna31_imagen_decidir(uuid, text, jsonb);
drop function if exists public.luna31_productos(text, text);
drop function if exists public.luna31_motos(text);
drop function if exists public.luna31_config(boolean);
drop function if exists public.luna31_imagen_interna(uuid, uuid);
drop function if exists public.luna31_imagen_ruta(uuid, uuid, text);

-- Borrado definitivo (NO se corre por defecto):
-- drop schema luna_conocimiento cascade;
-- alter table luna_prod.config drop column if exists conocimiento_activo;
-- delete from storage.objects where bucket_id = 'luna-referencias'; delete from storage.buckets where id = 'luna-referencias';

SELECT public.registrar_migracion('luna_31_aprendizaje_revertir.sql');
