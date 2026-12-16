-- 16/12/2026 — Interruptor: ¿el agente del CRM atiende comentarios?
-- Decisión del dueño: APAGADO hasta quitar la respuesta automática de
-- comentarios de Business Suite (gasta el único privado por comentario).
-- Los comentarios siguen entrando a la bandeja para que los conteste una persona.
-- Para encender (Morla), cuando se apague esa automatización:
--   update public.config_empresa set crm_agente_comentarios = true
--    where tenant_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE public.config_empresa
  ADD COLUMN IF NOT EXISTS crm_agente_comentarios boolean NOT NULL DEFAULT false;

SELECT public.registrar_migracion('crm_agente_comentarios_interruptor.sql');
