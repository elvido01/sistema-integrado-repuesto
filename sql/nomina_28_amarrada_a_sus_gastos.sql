-- (30/11/2026) MotoPréstamos, semana del 21/11: la nómina #28 (8,000) también se
-- tecleó como gastos (5,000 Sr. Caminero + 3,000 Eusebio). Se amarra cada gasto a
-- su empleado por el monto exacto. El cierre de ese día no se toca. Idempotente.
UPDATE public.nomina_detalle d
   SET gasto_id = g.id
  FROM public.nominas n, public.gastos_diarios g
 WHERE n.id = d.nomina_id
   AND n.compromiso_id = 'b9b1e6f1-e39c-4471-8acb-93900eeeabca'
   AND COALESCE(n.estado, '') <> 'anulada'
   AND g.id IN ('377b85ef-8389-4c54-b0f3-ea0b3423aec5', 'fc28ccbb-0551-43bb-961e-24e09a48ed7d')
   AND g.tenant_id = n.tenant_id AND NOT COALESCE(g.anulado, false)
   AND g.monto = d.neto AND d.gasto_id IS NULL;

SELECT public.registrar_migracion('nomina_28_amarrada_a_sus_gastos.sql');

SELECT e.nombre, d.neto, g.descripcion, g.fecha, public.compromiso_efectivo_pendiente(n.compromiso_id, 8000) AS pendiente
  FROM public.nominas n
  JOIN public.nomina_detalle d ON d.nomina_id = n.id
  LEFT JOIN public.empleados e ON e.id = d.empleado_id
  LEFT JOIN public.gastos_diarios g ON g.id = d.gasto_id
 WHERE n.compromiso_id = 'b9b1e6f1-e39c-4471-8acb-93900eeeabca';
