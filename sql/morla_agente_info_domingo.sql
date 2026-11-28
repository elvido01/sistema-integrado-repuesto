-- 28/11/2026: el dueño corrige el domingo: de 8:00 a.m. a 1:00 p.m. Se respeta
-- lo que él escribió en la pantalla (pagos) y solo se cambia el horario.
DO $$
DECLARE v_n int;
BEGIN
  UPDATE public.config_empresa
     SET crm_agente_info = 'Abrimos de lunes a sábado de 8:00 a.m. a 7:00 p.m. y los domingos de 8:00 a.m. a 1:00 p.m.' || E'\n' ||
                           'Enviamos a todo el país por Caribe Pack, APTPRA y Sitrabapu.' || E'\n' ||
                           'Aceptamos efectivo, transferencias y tarjeta de crédito.'
   WHERE tenant_id = '00000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'config_empresa: % filas', v_n; END IF;
END $$;
SELECT public.registrar_migracion('morla_agente_info_domingo.sql');
SELECT crm_agente_info FROM public.config_empresa WHERE tenant_id = '00000000-0000-0000-0000-000000000001';
