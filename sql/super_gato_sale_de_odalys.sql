-- (01/12/2026) El dueño: los RD$98,000 de SUPER GATO (PS-000020 y PS-000021) se
-- pagaron con el dinero del cierre del 30/11, que ya había entrado a OFICINA —
-- ODALYS. Salen de esa cuenta y no de la caja. Por la vía normal
-- (corregir_forma_pago_suplidor), solo si siguen como Efectivo. Idempotente.
DO $f$
DECLARE
  v_t   constant uuid := '766fe3d6-6885-4f2b-b2cc-1a91db696fb4';
  v_cta constant uuid := '88e08d17-50c0-46e2-b6bb-93530e75f9d0';
  v_u   uuid;
  r     record;
  j     json;
BEGIN
  -- Un usuario de la empresa (no se toca su empresa activa).
  SELECT p.id INTO v_u FROM public.profiles p
   WHERE p.tenant_id = v_t
     AND NOT EXISTS (SELECT 1 FROM public.usuario_tenant_activo a WHERE a.user_id = p.id AND a.tenant_id <> v_t)
   ORDER BY p.id LIMIT 1;
  IF v_u IS NULL THEN RAISE EXCEPTION 'sin usuario'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_u::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  IF public.get_user_tenant() IS DISTINCT FROM v_t THEN RAISE EXCEPTION 'empresa %', public.get_user_tenant(); END IF;

  FOR r IN SELECT id, numero, monto_pagado FROM public.pagos_suplidores
            WHERE id IN ('0b6d0f4b-3295-431b-a1cb-f3fe6d0a1b43', '6422e79d-f63e-4a3d-840f-5268219a3243')
              AND tenant_id = v_t AND NOT COALESCE(anulado, false)
              AND formas_pago -> 0 ->> 'forma' = 'Efectivo'
  LOOP
    j := public.corregir_forma_pago_suplidor(r.id,
      jsonb_build_array(jsonb_build_object('id', 1, 'forma', 'Transferencia', 'monto', r.monto_pagado,
                                           'referencia', 'Efectivo de la oficina 30/11')), v_cta);
    IF NOT COALESCE((j ->> 'ok')::boolean, false) THEN RAISE EXCEPTION '% %', r.numero, j; END IF;
  END LOOP;
END $f$;

SELECT public.registrar_migracion('super_gato_sale_de_odalys.sql');

SELECT ps.numero, ps.formas_pago -> 0 ->> 'forma' AS forma, mb.fecha, mb.tipo, round(mb.monto, 2) AS monto, mb.concepto,
       (SELECT round(c.saldo_inicial + COALESCE(sum(CASE WHEN m.tipo = 'ENTRADA' THEN m.monto ELSE -m.monto END), 0), 2)
          FROM public.cuentas_bancarias c LEFT JOIN public.movimientos_bancarios m ON m.cuenta_id = c.id
         WHERE c.id = '88e08d17-50c0-46e2-b6bb-93530e75f9d0' GROUP BY c.saldo_inicial) AS saldo_odalys
  FROM public.pagos_suplidores ps
  LEFT JOIN public.movimientos_bancarios mb ON mb.origen_id = ps.id AND mb.origen_tipo = 'pago_suplidor'
 WHERE ps.id IN ('0b6d0f4b-3295-431b-a1cb-f3fe6d0a1b43', '6422e79d-f63e-4a3d-840f-5268219a3243');
