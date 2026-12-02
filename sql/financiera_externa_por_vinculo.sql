-- ════════════════════════════════════════════════════════════════════
-- Recibo de Pago de la app: la financiera sale del VÍNCULO, no del nombre
-- (02/12/2026)
-- ════════════════════════════════════════════════════════════════════
-- _get_financiera_externa_tenant() adivinaba la financiera por el NOMBRE
-- ('%naranjo%', '%motoprestamo%', feat_financiera) entre TODAS las empresas.
-- Probado el 02/12 como el gerente de CAMINERO MOTORS: devolvía INVERSIONES
-- EL NARANJO, no MotoPréstamos (cuyo nombre dice "narajos", sin la n). El
-- Recibo de Pago de la app (buscar cliente, ver cuotas, registrar el pago)
-- habría cobrado en la financiera equivocada. Nadie lo había usado todavía
-- (cero recibos con origen 'movil' de ese tipo).
--
-- Es el mismo error que se cerró en sql/fix_fuga_financiera_externa.sql para
-- las tarjetas del Inicio, y la misma regla: la financiera es la de
-- config_empresa.financiera_tenant_id (financiera_vinculada_tenant()). Quien
-- no la tenga configurada no ve nada de otra empresa.
-- Re-ejecutable.
-- ════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public._get_financiera_externa_tenant()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_tenant uuid := public.get_user_tenant();
  v_fin uuid;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'No se pudo determinar el tenant';
  END IF;

  -- NUNCA por nombre: ver sql/fix_fuga_financiera_externa.sql
  v_fin := public.financiera_vinculada_tenant();

  IF v_fin IS NULL THEN
    RAISE EXCEPTION 'Esta empresa no tiene una financiera vinculada';
  END IF;

  RETURN v_fin;
END;
$fn$;

REVOKE EXECUTE ON FUNCTION public._get_financiera_externa_tenant() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._get_financiera_externa_tenant() TO authenticated;

SELECT public.registrar_migracion('financiera_externa_por_vinculo.sql');
