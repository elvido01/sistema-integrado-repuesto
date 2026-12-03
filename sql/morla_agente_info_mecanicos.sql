-- =====================================================================
-- AGENTE IA DE MORLA: TIENE MECÁNICOS (03/12/2026)
-- =====================================================================
-- El examen del agente pilló que a "¿tiene mecánicos que sepan montar
-- cigüeñal?" contestaba "sí tenemos mecánicos" sin que estuviera escrito en
-- ningún lado. El dueño confirma que SÍ tienen. Se escribe en la información
-- de la tienda (lo mismo que se edita en Agente IA) para que lo diga con base.
-- El costo del montaje no está: lo da una persona. Idempotente.
-- =====================================================================

UPDATE public.config_empresa
   SET crm_agente_info = rtrim(crm_agente_info) || E'\nTenemos mecánicos que montan las piezas que se compran aquí. El costo del montaje lo confirma una persona.'
 WHERE tenant_id = '00000000-0000-0000-0000-000000000001'
   AND crm_agente_info NOT ILIKE '%mecánicos%';

SELECT crm_agente_info FROM public.config_empresa WHERE tenant_id = '00000000-0000-0000-0000-000000000001';

SELECT public.registrar_migracion('morla_agente_info_mecanicos.sql');
