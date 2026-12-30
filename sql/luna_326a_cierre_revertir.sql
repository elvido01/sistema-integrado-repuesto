-- RETIRADA en 3.2.6-B: la reversión anterior de sql/luna_326a_cierre.sql borraba oportunidades, historial y aprobaciones (DROP TABLE / DROP COLUMN).
-- Emergencia: sql/luna_326b_cierre_emergencia.sql · Reversión sin perder datos: sql/luna_326b_cierre_revertir_funcional.sql
do $x$ begin raise exception 'esta reversión borraba datos comerciales: usa sql/luna_326b_cierre_revertir_funcional.sql'; end $x$;
