-- =====================================================================
-- MOTOPRÉSTAMOS CAMINERO MORLA: GPS Y SEGURO DEL 30/11 → PAGO A TERCEROS
-- =====================================================================
-- (02/12/2026) Se registraron como gasto «Operativo» antes de que la
-- empresa tuviera el modo «Pago a terceros». Son los de la solicitud #1
-- (GPS 2,500 + seguro 1,000, mismos montos). Se amarran a esa solicitud:
-- así salen del reporte de gastos y NO vuelven a salir como pendientes
-- (si no, se podían pagar dos veces). Monto, fecha y afecta_caja no se
-- tocan: la caja y el cierre de ese día quedan igual.
-- =====================================================================

WITH sol AS (
  SELECT id, cliente_id, numero, cliente_nombre FROM public.solicitudes_compras
   WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND numero = 1
)
UPDATE public.gastos_diarios g
   SET es_tercero = true,
       tipo_gasto = 'Terceros',
       concepto_tercero = upper(g.descripcion),
       solicitud_id = sol.id,
       cliente_id = COALESCE(g.cliente_id, sol.cliente_id),
       cliente_tenant_id = CASE WHEN COALESCE(g.cliente_id, sol.cliente_id) IS NOT NULL
                                THEN COALESCE(g.cliente_tenant_id, g.tenant_id) END,
       descripcion = upper(g.descripcion) || ' — ' || sol.cliente_nombre || ' (Sol. ' || sol.numero || ')'
  FROM sol
 WHERE g.id IN ('b94b6586-a915-4784-9d87-300f9c6e859b', 'e06d2580-6340-407f-bd96-57c8ba75041c')
   AND g.tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80'
   AND NOT COALESCE(g.es_tercero, false)
RETURNING g.id, g.fecha, g.monto, g.afecta_caja, g.concepto_tercero, g.descripcion;

SELECT public.registrar_migracion('terceros_mpcm_reclasificar_3011.sql');
