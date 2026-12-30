-- Deshace sql/crm_agenda_telefono.sql (30/12/2026). El Sales Hub vuelve solo al nombre del perfil.
DROP FUNCTION IF EXISTS public.crm_agenda_nombrar(text, text);
DROP FUNCTION IF EXISTS public.crm_agenda_registrar(jsonb);
DROP TABLE IF EXISTS public.crm_agenda_telefono;
SELECT public.registrar_migracion('crm_agenda_telefono_revertir.sql');
