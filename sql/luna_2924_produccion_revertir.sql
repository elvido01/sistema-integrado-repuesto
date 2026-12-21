-- ============================================================================
-- Luna 2.9.2.4 — DESINSTALAR el motor nuevo de producción (conserva los datos).
--
-- Para volver al motor anterior NO hace falta esto: basta el botón «REGRESAR AL MOTOR ANTERIOR»
-- del Administrador de IA (o select public.luna_prod_revertir('<empresa>', 'motivo')).
-- Esto quita las funciones: crm-agente, al no encontrar luna_prod_motor_para, sigue con el
-- motor anterior (el selector falla cerrado hacia «anterior»). Las tablas de luna_prod quedan
-- (memoria, decisiones, consumo, eventos) para la auditoría; se borran a mano si se decide.
-- ============================================================================
update luna_prod.config set motor = 'anterior', porcentaje = 0, actualizado_en = now(), motivo = 'desinstalación 2.9.2.4' where motor <> 'anterior';
insert into luna_prod.eventos (tenant_id, tipo, a, motivo) select tenant_id, 'reversion_manual', 'anterior', 'desinstalación 2.9.2.4' from luna_prod.config;

drop function if exists public.luna_prod_motor_para(uuid);
drop function if exists public.luna_prod_tomar(uuid, uuid);
drop function if exists public.luna_prod_guardar(uuid, uuid, jsonb, jsonb);
drop function if exists public.luna_prod_marcar_envio(uuid, boolean, uuid, text);
drop function if exists public.luna_prod_marcar_envio(uuid, boolean, uuid, text, boolean);
drop function if exists public.luna_prod_inventario(uuid, text, jsonb);
drop function if exists public.luna_prod_salud(uuid);
drop function if exists public.luna_prod_resumen_dia(uuid, date);
drop function if exists public.luna_prod_cambiar(uuid, text, int, text);
drop function if exists public.luna_prod_probar_reversion(uuid, uuid);
drop function if exists public.luna_motor_panel();
drop function if exists public.luna_motor_decisiones(int, text);
drop function if exists public.luna_motor_cambiar(text, int, text);
drop function if exists public.luna_motor_regresar(text);
drop function if exists public.luna_prod_revertir(uuid, text, boolean, jsonb, uuid);
drop function if exists public._luna_motor_admin();
drop function if exists public.luna_prod_repaso_lanzar(int, int);
drop function if exists public.luna_prod_repaso_tomar(text);

SELECT public.registrar_migracion('luna_2924_produccion_revertir.sql');
