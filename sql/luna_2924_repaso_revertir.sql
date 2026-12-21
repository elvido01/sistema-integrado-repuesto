-- Luna 2.9.2.4 — quita el repaso en sombra (las decisiones de sombra ya guardadas se conservan).
drop function if exists public.luna_prod_repaso_lanzar(int, int);
drop function if exists public.luna_prod_repaso_tomar(text);

SELECT public.registrar_migracion('luna_2924_repaso_revertir.sql');
