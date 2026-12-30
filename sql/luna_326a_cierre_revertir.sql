-- RETIRADA en 3.2.6-B: la reversión anterior de sql/luna_326a_cierre.sql borraba oportunidades, historial y aprobaciones (DROP TABLE / DROP COLUMN).
-- Volver atrás TikTok de una empresa: select public.luna_prod_canal_revertir('tiktok', 'motivo'); · Toda la plataforma (excepcional): sql/luna_326b_cierre_revertir_plataforma.sql
do $x$ begin raise exception 'esta reversión borraba datos comerciales: usa luna_prod_canal_revertir (una empresa) o luna_326b_cierre_revertir_plataforma.sql (todas)'; end $x$;
