-- revertir 31b
drop function if exists public.luna31_corregir(uuid, text, text, text);
drop function if exists public.luna31_correcciones();
SELECT public.registrar_migracion('luna_31b_correcciones_revertir.sql');
