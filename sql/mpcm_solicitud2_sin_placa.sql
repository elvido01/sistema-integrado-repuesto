-- (03/12/2026) MotoPréstamos Caminero Morla, solicitud #2: «placa y matrícula»
-- se marcó por error (monto 0). Se desmarca; el dueño lo confirmó.
UPDATE public.solicitudes_compras
   SET incluye_placa = false
 WHERE tenant_id = '64b0663a-349f-4c57-a906-0bb66c056e80' AND numero = 2
   AND incluye_placa AND COALESCE(monto_placa, 0) = 0
RETURNING numero, cliente_nombre, incluye_gps, monto_gps, incluye_seguro, monto_seguro, incluye_casco, incluye_placa;

SELECT public.registrar_migracion('mpcm_solicitud2_sin_placa.sql');
